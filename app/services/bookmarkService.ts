import { and, eq } from "drizzle-orm";
import { db } from "~/db";
import { lessonBookmarks, lessons, modules } from "~/db/schema";
import { isUserEnrolled } from "./enrollmentService";

export function getBookmarkedLessonIds(params: {
  userId: number;
  courseId: number;
}) {
  return db
    .select({ lessonId: lessonBookmarks.lessonId })
    .from(lessonBookmarks)
    .innerJoin(lessons, eq(lessons.id, lessonBookmarks.lessonId))
    .innerJoin(modules, eq(modules.id, lessons.moduleId))
    .where(
      and(
        eq(lessonBookmarks.userId, params.userId),
        eq(modules.courseId, params.courseId)
      )
    )
    .all()
    .map((row) => row.lessonId);
}

export function setLessonBookmark(params: {
  userId: number;
  courseId: number;
  lessonId: number;
  bookmarked: boolean;
}): boolean {
  return db.transaction(() => {
    const lesson = db
      .select({ id: lessons.id })
      .from(lessons)
      .innerJoin(modules, eq(modules.id, lessons.moduleId))
      .where(
        and(
          eq(lessons.id, params.lessonId),
          eq(modules.courseId, params.courseId)
        )
      )
      .get();
    if (!lesson || !isUserEnrolled(params.userId, params.courseId))
      return false;
    if (params.bookmarked) {
      db.insert(lessonBookmarks)
        .values({ userId: params.userId, lessonId: params.lessonId })
        .onConflictDoNothing()
        .run();
    } else {
      db.delete(lessonBookmarks)
        .where(
          and(
            eq(lessonBookmarks.userId, params.userId),
            eq(lessonBookmarks.lessonId, params.lessonId)
          )
        )
        .run();
    }
    return true;
  });
}
