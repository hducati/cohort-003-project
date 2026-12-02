import { and, asc, desc, eq, gt, isNull, lt, sql } from "drizzle-orm";
import { db } from "~/db";
import {
  courseComments,
  courses,
  enrollments,
  users,
  CourseStatus,
  UserRole,
} from "~/db/schema";
import { commentCommand, type CommentCommand } from "~/lib/comment-contract";

export class CommentError extends Error {
  constructor(
    message: string,
    public status: number
  ) {
    super(message);
  }
}

export function getDiscussionAccess(input: {
  courseId: number;
  userId: number | null;
}) {
  const course = db
    .select()
    .from(courses)
    .where(eq(courses.id, input.courseId))
    .get();
  if (!course) throw new CommentError("Course not found.", 404);
  const user =
    input.userId === null
      ? undefined
      : db.select().from(users).where(eq(users.id, input.userId)).get();
  const canModerate =
    !!user && (user.role === UserRole.Admin || user.id === course.instructorId);
  const enrolled =
    !!user &&
    !!db
      .select({ id: enrollments.id })
      .from(enrollments)
      .where(
        and(
          eq(enrollments.userId, user.id),
          eq(enrollments.courseId, course.id)
        )
      )
      .get();
  return {
    canRead: canModerate || enrolled,
    canModerate,
    canWrite:
      (canModerate || enrolled) && course.status !== CourseStatus.Archived,
  };
}

function requireAccess(input: { courseId: number; userId: number | null }) {
  const access = getDiscussionAccess(input);
  if (!access.canRead)
    throw new CommentError(
      "Sign in and enroll in this course to join the discussion.",
      input.userId === null ? 401 : 403
    );
  return access;
}

function commentQuery(courseId: number) {
  return db
    .select({
      id: courseComments.id,
      parentId: courseComments.parentId,
      authorId: courseComments.authorId,
      authorName: users.name,
      badge: sql<
        "Instructor" | "Admin" | null
      >`case when ${users.id} = ${courses.instructorId} then 'Instructor' when ${users.role} = 'admin' then 'Admin' else null end`,
      body: courseComments.body,
      removal: courseComments.removal,
      createdAt: courseComments.createdAt,
      editedAt: courseComments.editedAt,
      replyCount: sql<number>`(select count(*) from course_comments replies where replies.parent_id = ${courseComments.id} and replies.course_id = ${courseId})`,
    })
    .from(courseComments)
    .innerJoin(users, eq(users.id, courseComments.authorId))
    .innerJoin(courses, eq(courses.id, courseComments.courseId));
}

function findComment(input: { courseId: number; id: number }) {
  const comment = db
    .select()
    .from(courseComments)
    .where(
      and(
        eq(courseComments.courseId, input.courseId),
        eq(courseComments.id, input.id)
      )
    )
    .get();
  if (!comment) throw new CommentError("Comment not found.", 404);
  return comment;
}

export function listCourseComments(input: {
  courseId: number;
  userId: number | null;
  parentId: number | null;
  cursor: number | null;
}) {
  requireAccess(input);
  if (input.parentId !== null) {
    const parent = findComment({
      courseId: input.courseId,
      id: input.parentId,
    });
    if (parent.parentId !== null)
      throw new CommentError("Replies cannot have replies.", 400);
  }
  const replies = input.parentId !== null;
  const rows = commentQuery(input.courseId)
    .where(
      and(
        eq(courseComments.courseId, input.courseId),
        input.parentId === null
          ? isNull(courseComments.parentId)
          : eq(courseComments.parentId, input.parentId),
        input.cursor === null
          ? undefined
          : replies
            ? gt(courseComments.id, input.cursor)
            : lt(courseComments.id, input.cursor)
      )
    )
    .orderBy(replies ? asc(courseComments.id) : desc(courseComments.id))
    .limit(21)
    .all();
  const items = rows.slice(0, 20);
  return {
    items,
    nextCursor: rows.length > 20 ? (items.at(-1)?.id ?? null) : null,
  };
}

export function mutateCourseComment(input: {
  courseId: number;
  userId: number;
  command: CommentCommand;
}) {
  const command = commentCommand.parse(input.command);
  return db.transaction(() => {
    const access = requireAccess(input);
    if (command.kind !== "remove" && !access.canWrite)
      throw new CommentError(
        "This course is archived. Discussion is read-only.",
        403
      );
    let id: number;
    if (command.kind === "create") {
      if (command.parentId !== null) {
        const parent = findComment({
          courseId: input.courseId,
          id: command.parentId,
        });
        if (parent.parentId !== null)
          throw new CommentError("Replies cannot have replies.", 400);
        if (parent.removal !== null)
          throw new CommentError("This conversation is closed.", 409);
      }
      id = db
        .insert(courseComments)
        .values({
          courseId: input.courseId,
          authorId: input.userId,
          parentId: command.parentId,
          body: command.body,
        })
        .returning({ id: courseComments.id })
        .get().id;
    } else {
      const comment = findComment({ courseId: input.courseId, id: command.id });
      const own = comment.authorId === input.userId;
      if (!own && (command.kind === "edit" || !access.canModerate))
        throw new CommentError("You cannot change this comment.", 403);
      if (comment.removal !== null)
        throw new CommentError("This comment has already been removed.", 409);
      id = comment.id;
      db.update(courseComments)
        .set(
          command.kind === "edit"
            ? { body: command.body, editedAt: new Date().toISOString() }
            : { body: null, removal: own ? "author" : "moderator" }
        )
        .where(eq(courseComments.id, id))
        .run();
    }
    const comment = commentQuery(input.courseId)
      .where(eq(courseComments.id, id))
      .get();
    if (!comment) throw new Error("Saved comment was not found.");
    return { comment };
  });
}
