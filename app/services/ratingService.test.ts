import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestDb, seedBaseData } from "~/test/setup";
import {
  courseRatings,
  enrollments,
  lessons,
  modules,
  users,
  UserRole,
  courses,
  CourseStatus,
} from "~/db/schema";
import { eq } from "drizzle-orm";

let testDb: ReturnType<typeof createTestDb>;
let base: ReturnType<typeof seedBaseData>;
vi.mock("~/db", () => ({
  get db() {
    return testDb;
  },
}));

import {
  canRateCourse,
  getUserCourseRating,
  saveCourseRating,
} from "./ratingService";
import {
  buildCourseQuery,
  getCourseBySlug,
  getCourseWithDetails,
} from "./courseService";
import { getUserEnrolledCourses } from "./enrollmentService";
import { markLessonComplete } from "./progressService";

function graduate(userId = base.user.id, courseId = base.course.id) {
  testDb
    .insert(enrollments)
    .values({ userId, courseId, completedAt: new Date().toISOString() })
    .run();
}
function rate(stars: number, userId = base.user.id, courseId = base.course.id) {
  return saveCourseRating({ userId, courseId, stars });
}

describe("course star ratings", () => {
  beforeEach(() => {
    testDb = createTestDb();
    base = seedBaseData(testDb);
  });
  afterEach(() => {
    testDb.$client.close();
  });

  it("shows no average for an unrated course", () => {
    expect(getCourseWithDetails(base.course.id)).toMatchObject({
      averageRating: null,
      ratingCount: 0,
    });
    expect(getUserCourseRating(base.user.id, base.course.id)).toBeNull();
  });

  it("rejects non-students, unfinished enrollments and the course instructor", () => {
    expect(rate(5)).toEqual({ kind: "forbidden" });
    testDb
      .insert(enrollments)
      .values({ userId: base.user.id, courseId: base.course.id })
      .run();
    expect(rate(5)).toEqual({ kind: "forbidden" });
    graduate(base.instructor.id);
    expect(rate(5, base.instructor.id)).toEqual({ kind: "forbidden" });
    expect(testDb.select().from(courseRatings).all()).toHaveLength(0);
  });

  it("accepts all completed lessons without requiring an enrollment timestamp", () => {
    testDb
      .insert(enrollments)
      .values({ userId: base.user.id, courseId: base.course.id })
      .run();
    const mod = testDb
      .insert(modules)
      .values({ courseId: base.course.id, title: "Module", position: 0 })
      .returning()
      .get();
    const content = testDb
      .insert(lessons)
      .values(
        [0, 1].map((position) => ({
          moduleId: mod.id,
          title: "Lesson",
          position,
        }))
      )
      .returning()
      .all();
    markLessonComplete(base.user.id, content[0].id);
    expect(canRateCourse(base.user.id, base.course.id)).toBe(false);
    markLessonComplete(base.user.id, content[1].id);
    expect(rate(4)).toEqual({ kind: "saved" });
  });

  it("updates one vote and exposes the same aggregate in the catalog, details and dashboard", () => {
    graduate();
    const other = testDb
      .insert(users)
      .values({
        name: "Graduate",
        email: "graduate@example.com",
        role: UserRole.Student,
      })
      .returning()
      .get();
    graduate(other.id);
    rate(5);
    rate(2, other.id);
    expect(getCourseWithDetails(base.course.id)).toMatchObject({
      averageRating: 3.5,
      ratingCount: 2,
    });
    rate(4);
    expect(getUserCourseRating(base.user.id, base.course.id)).toBe(4);
    const expected = { averageRating: 3, ratingCount: 2 };
    expect(getCourseBySlug(base.course.slug)).toMatchObject(expected);
    expect(
      buildCourseQuery(null, null, CourseStatus.Published, null, 50, 0)[0]
    ).toMatchObject(expected);
    expect(getUserEnrolledCourses(base.user.id)[0]).toMatchObject(expected);
    expect(testDb.select().from(courseRatings).all()).toHaveLength(2);
  });

  it("keeps ratings isolated between courses", () => {
    graduate();
    rate(5);
    const other = testDb
      .insert(courses)
      .values({ ...base.course, id: undefined, slug: "other-course" })
      .returning()
      .get();
    expect(getCourseWithDetails(other.id)).toMatchObject({
      averageRating: null,
      ratingCount: 0,
    });
    expect(rate(1, base.user.id, other.id)).toEqual({ kind: "forbidden" });
  });

  it.each([0, 6, -1, 2.5, NaN, Infinity])(
    "rejects invalid stars %s at the service boundary",
    (stars) => {
      graduate();
      expect(() => rate(stars)).toThrow();
      expect(testDb.select().from(courseRatings).all()).toHaveLength(0);
    }
  );

  it("enforces integer stars and unique votes in SQLite itself", () => {
    graduate();
    rate(5);
    expect(() =>
      testDb
        .insert(courseRatings)
        .values({ userId: base.user.id, courseId: base.course.id, stars: 4 })
        .run()
    ).toThrow();
    for (const stars of [0, 6, 2.5]) {
      expect(() => testDb.update(courseRatings).set({ stars }).run()).toThrow();
    }
    expect(getUserCourseRating(base.user.id, base.course.id)).toBe(5);
  });

  it("removes ratings when their course is deleted", () => {
    graduate();
    rate(5);
    testDb.delete(enrollments).run();
    testDb.delete(courses).where(eq(courses.id, base.course.id)).run();
    expect(testDb.select().from(courseRatings).all()).toHaveLength(0);
  });
});
