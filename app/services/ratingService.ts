import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "~/db";
import { courseRatings, courses, LessonProgressStatus } from "~/db/schema";
import { findEnrollment } from "./enrollmentService";
import {
  getLessonProgressForCourse,
  getTotalLessonCount,
} from "./progressService";

export const ratingInputSchema = z.object({
  stars: z.coerce.number().int().min(1).max(5),
});

export function canRateCourse(userId: number, courseId: number) {
  const course = db
    .select()
    .from(courses)
    .where(eq(courses.id, courseId))
    .get();
  if (!course || course.instructorId === userId) return false;
  const enrollment = findEnrollment(userId, courseId);
  if (!enrollment) return false;
  if (enrollment.completedAt) return true;
  const total = getTotalLessonCount(courseId);
  const completed = new Set(
    getLessonProgressForCourse(userId, courseId)
      .filter((lesson) => lesson.status === LessonProgressStatus.Completed)
      .map((lesson) => lesson.lessonId)
  );
  return total > 0 && completed.size === total;
}

export function getUserCourseRating(userId: number, courseId: number) {
  return (
    db
      .select()
      .from(courseRatings)
      .where(
        and(
          eq(courseRatings.userId, userId),
          eq(courseRatings.courseId, courseId)
        )
      )
      .get()?.stars ?? null
  );
}

export function saveCourseRating(input: {
  userId: number;
  courseId: number;
  stars: number;
}) {
  const { stars } = ratingInputSchema.parse(input);
  return db.transaction(() => {
    if (!canRateCourse(input.userId, input.courseId)) {
      return { kind: "forbidden" } as const;
    }
    db.insert(courseRatings)
      .values({ ...input, stars })
      .onConflictDoUpdate({
        target: [courseRatings.courseId, courseRatings.userId],
        set: { stars },
      })
      .run();
    return { kind: "saved" } as const;
  });
}
