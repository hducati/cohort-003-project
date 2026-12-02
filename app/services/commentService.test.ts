import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { createTestDb, seedBaseData } from "~/test/setup";
import {
  courseComments,
  courses,
  enrollments,
  users,
  CourseStatus,
  UserRole,
} from "~/db/schema";

let testDb: ReturnType<typeof createTestDb>;
let base: ReturnType<typeof seedBaseData>;
vi.mock("~/db", () => ({
  get db() {
    return testDb;
  },
}));
import {
  getDiscussionAccess,
  listCourseComments,
  mutateCourseComment,
} from "./commentService";
import { type CommentCommand } from "~/lib/comment-contract";

function mutate(
  command: CommentCommand,
  userId = base.user.id,
  courseId = base.course.id
) {
  return mutateCourseComment({ userId, courseId, command }).comment;
}
function create(
  body = "A question",
  parentId: number | null = null,
  userId = base.user.id
) {
  return mutate({ kind: "create", body, parentId }, userId);
}
function list(
  parentId: number | null = null,
  cursor: number | null = null,
  userId: number | null = base.user.id
) {
  return listCourseComments({
    courseId: base.course.id,
    userId,
    parentId,
    cursor,
  });
}
function addUser(role = UserRole.Student) {
  return testDb
    .insert(users)
    .values({ name: "Other", email: `other-${role}@example.com`, role })
    .returning()
    .get();
}

describe("course discussion", () => {
  beforeEach(() => {
    testDb = createTestDb();
    base = seedBaseData(testDb);
    testDb
      .insert(enrollments)
      .values({ userId: base.user.id, courseId: base.course.id })
      .run();
  });
  afterEach(() => testDb.$client.close());

  it("allows unfinished enrollments, the course instructor and admins", () => {
    const admin = addUser(UserRole.Admin);
    expect(create().body).toBe("A question");
    expect(create("Teaching", null, base.instructor.id).badge).toBe(
      "Instructor"
    );
    expect(create("Support", null, admin.id).badge).toBe("Admin");
    expect(list().items).toHaveLength(3);
  });

  it("protects reads and writes from anonymous, unenrolled and unrelated instructors", () => {
    create("Private course conversation");
    const outsider = addUser();
    const instructor = addUser(UserRole.Instructor);
    for (const userId of [null, outsider.id, instructor.id, 99999]) {
      expect(
        getDiscussionAccess({ courseId: base.course.id, userId }).canRead
      ).toBe(false);
      expect(() => list(null, null, userId)).toThrow("Sign in and enroll");
      if (userId !== null)
        expect(() => create("Intrusion", null, userId)).toThrow(
          "Sign in and enroll"
        );
    }
    testDb.delete(enrollments).run();
    expect(() => list()).toThrow();
    expect(() => mutate({ kind: "remove", id: 1 })).toThrow();
  });

  it("keeps roots newest first and replies chronological, in stable batches of 20", () => {
    const roots = Array.from({ length: 45 }, (_, i) => create(`Root ${i}`));
    const first = list();
    expect(first.items.map((item) => item.id)).toEqual(
      roots
        .slice(25)
        .reverse()
        .map((item) => item.id)
    );
    expect(first.items).toHaveLength(20);
    create("Inserted after first page");
    const second = list(null, first.nextCursor);
    expect(second.items.map((item) => item.id)).toEqual(
      roots
        .slice(5, 25)
        .reverse()
        .map((item) => item.id)
    );
    expect(list(null, second.nextCursor).items).toHaveLength(5);
    const parent = roots[0];
    const replies = Array.from({ length: 21 }, (_, i) =>
      create(`Reply ${i}`, parent.id)
    );
    const replyPage = list(parent.id);
    expect(replyPage.items.map((item) => item.id)).toEqual(
      replies.slice(0, 20).map((item) => item.id)
    );
    expect(
      list(parent.id, replyPage.nextCursor).items.map((item) => item.id)
    ).toEqual([replies[20].id]);
  });

  it("rejects nested replies and cross-course reads, replies, edits and removals", () => {
    const parent = create();
    const reply = create("Answer", parent.id);
    expect(() => create("Nested", reply.id)).toThrow(
      "Replies cannot have replies"
    );
    expect(() => list(reply.id)).toThrow("Replies cannot have replies");
    const other = testDb
      .insert(courses)
      .values({ ...base.course, id: undefined, slug: "other" })
      .returning()
      .get();
    for (const command of [
      { kind: "create", body: "Wrong course", parentId: parent.id },
      { kind: "edit", body: "Changed", id: parent.id },
      { kind: "remove", id: parent.id },
    ] satisfies CommentCommand[]) {
      expect(() => mutate(command, base.instructor.id, other.id)).toThrow(
        "Comment not found"
      );
    }
    expect(() =>
      listCourseComments({
        courseId: other.id,
        userId: base.instructor.id,
        parentId: parent.id,
        cursor: null,
      })
    ).toThrow("Comment not found");
  });

  it("allows only the author to edit, and records edits without changing creation order", () => {
    const parent = create();
    const other = addUser();
    testDb
      .insert(enrollments)
      .values({ userId: other.id, courseId: base.course.id })
      .run();
    expect(() =>
      mutate({ kind: "edit", id: parent.id, body: "No" }, other.id)
    ).toThrow();
    expect(() => mutate({ kind: "remove", id: parent.id }, other.id)).toThrow();
    expect(() =>
      mutate({ kind: "edit", id: parent.id, body: "No" }, base.instructor.id)
    ).toThrow();
    const updated = mutate({
      kind: "edit",
      id: parent.id,
      body: "  Updated\nquestion  ",
    });
    expect(updated).toMatchObject({
      body: "Updated\nquestion",
      createdAt: parent.createdAt,
    });
    expect(updated.editedAt).not.toBeNull();
    expect(updated).not.toHaveProperty("email");
  });

  it.each(["author", "instructor", "admin"])(
    "preserves answers and closes the conversation when removed by %s",
    (actor) => {
      const parent = create("Original private text");
      const reply = create("Surviving answer", parent.id);
      const userId =
        actor === "author"
          ? base.user.id
          : actor === "instructor"
            ? base.instructor.id
            : addUser(UserRole.Admin).id;
      expect(mutate({ kind: "remove", id: parent.id }, userId)).toMatchObject({
        body: null,
        removal: actor === "author" ? "author" : "moderator",
        replyCount: 1,
      });
      expect(list(parent.id).items[0].body).toBe("Surviving answer");
      expect(() => create("Late reply", parent.id)).toThrow("closed");
      expect(() =>
        mutate({ kind: "edit", id: parent.id, body: "Restore" })
      ).toThrow("already been removed");
      expect(
        mutate({ kind: "edit", id: reply.id, body: "Updated answer" }).body
      ).toBe("Updated answer");
      expect(mutate({ kind: "remove", id: reply.id }).body).toBeNull();
      expect(JSON.stringify(list())).not.toContain("Original private text");
      expect(
        testDb
          .select()
          .from(courseComments)
          .where(eq(courseComments.id, parent.id))
          .get()?.body
      ).toBeNull();
    }
  );

  it("archives discussion without disabling deletion and moderation", () => {
    const parent = create();
    const reply = create("Reply", parent.id);
    testDb.update(courses).set({ status: CourseStatus.Archived }).run();
    expect(
      getDiscussionAccess({ courseId: base.course.id, userId: base.user.id })
    ).toMatchObject({ canRead: true, canWrite: false });
    expect(list().items).toHaveLength(1);
    for (const userId of [
      base.user.id,
      base.instructor.id,
      addUser(UserRole.Admin).id,
    ]) {
      expect(() => create("New", null, userId)).toThrow("archived");
      expect(() => create("New", parent.id, userId)).toThrow("archived");
    }
    expect(() =>
      mutate({ kind: "edit", id: parent.id, body: "Change" })
    ).toThrow("archived");
    mutate({ kind: "remove", id: parent.id }, base.instructor.id);
    mutate({ kind: "remove", id: reply.id });
    expect(list(parent.id).items[0].removal).toBe("author");
  });

  it.each(["", " \n\t ", "x".repeat(2001)])(
    "rejects invalid body %# for creates and edits",
    (body) => {
      const parent = create();
      expect(() => create(body)).toThrow();
      expect(() => mutate({ kind: "edit", id: parent.id, body })).toThrow();
      expect(list().items[0].body).toBe("A question");
    }
  );

  it("accepts 2,000 characters and stores markup as plain text", () => {
    expect(create("x".repeat(2000)).body).toHaveLength(2000);
    expect(create('<script>alert("test")</script>').body).toBe(
      '<script>alert("test")</script>'
    );
  });
  it("enforces content and tombstone consistency in SQLite", () => {
    const comment = create();
    for (const change of [
      { body: null, removal: null },
      { body: "", removal: null },
      { body: "x".repeat(2001), removal: null },
      { body: "Hidden text", removal: "author" },
    ] satisfies Partial<typeof courseComments.$inferInsert>[]) {
      expect(() =>
        testDb
          .update(courseComments)
          .set(change)
          .where(eq(courseComments.id, comment.id))
          .run()
      ).toThrow();
    }
  });
});
