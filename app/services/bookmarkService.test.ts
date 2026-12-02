import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestDb, seedBaseData } from "~/test/setup";
import * as schema from "~/db/schema";

let testDb: ReturnType<typeof createTestDb>;
vi.mock("~/db", () => ({
  get db() {
    return testDb;
  },
}));
import { getBookmarkedLessonIds, setLessonBookmark } from "./bookmarkService";
import { markLessonComplete } from "./progressService";

let params: { userId: number; courseId: number; lessonId: number };
let otherUserId: number;
beforeEach(() => {
  testDb = createTestDb();
  const base = seedBaseData(testDb);
  otherUserId = base.instructor.id;
  const mod = testDb
    .insert(schema.modules)
    .values({ courseId: base.course.id, title: "Module", position: 1 })
    .returning()
    .get();
  const lesson = testDb
    .insert(schema.lessons)
    .values({ moduleId: mod.id, title: "Lesson", position: 1 })
    .returning()
    .get();
  params = {
    userId: base.user.id,
    courseId: base.course.id,
    lessonId: lesson.id,
  };
  testDb
    .insert(schema.enrollments)
    .values({ userId: params.userId, courseId: params.courseId })
    .run();
});
afterEach(() => testDb.$client.close());

describe("private lesson bookmarks", () => {
  it("persists after completion until explicitly removed", () => {
    expect(setLessonBookmark({ ...params, bookmarked: true })).toBe(true);
    markLessonComplete(params.userId, params.lessonId);
    expect(getBookmarkedLessonIds(params)).toEqual([params.lessonId]);
    setLessonBookmark({ ...params, bookmarked: false });
    expect(getBookmarkedLessonIds(params)).toEqual([]);
  });
  it("keeps reads and removals private to each student", () => {
    testDb
      .insert(schema.enrollments)
      .values({ userId: otherUserId, courseId: params.courseId })
      .run();
    setLessonBookmark({ ...params, bookmarked: true });
    const other = { ...params, userId: otherUserId };
    expect(getBookmarkedLessonIds(other)).toEqual([]);
    setLessonBookmark({ ...other, bookmarked: true });
    setLessonBookmark({ ...other, bookmarked: false });
    expect(getBookmarkedLessonIds(params)).toEqual([params.lessonId]);
  });
  it("makes repeated add and remove requests idempotent", () => {
    setLessonBookmark({ ...params, bookmarked: true });
    setLessonBookmark({ ...params, bookmarked: true });
    expect(getBookmarkedLessonIds(params)).toEqual([params.lessonId]);
    setLessonBookmark({ ...params, bookmarked: false });
    expect(setLessonBookmark({ ...params, bookmarked: false })).toBe(true);
  });
  it("rejects unenrolled users and lessons outside the requested course", () => {
    expect(
      setLessonBookmark({ ...params, userId: otherUserId, bookmarked: true })
    ).toBe(false);
    expect(
      setLessonBookmark({ ...params, courseId: 9999, bookmarked: true })
    ).toBe(false);
    expect(
      setLessonBookmark({ ...params, lessonId: 9999, bookmarked: true })
    ).toBe(false);
    expect(getBookmarkedLessonIds(params)).toEqual([]);
  });
});
