import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestDb, seedBaseData } from "~/test/setup";
import { enrollments } from "~/db/schema";
import { setCurrentUserId } from "~/lib/session";
import { commentPageSchema, commentResultSchema } from "~/lib/comment-contract";
let testDb: ReturnType<typeof createTestDb>;
let base: ReturnType<typeof seedBaseData>;
vi.mock("~/db", () => ({
  get db() {
    return testDb;
  },
}));
import { loader, action } from "./courses.$slug.comments";

async function args(
  options: {
    body?: unknown;
    userId?: number | null;
    query?: string;
    origin?: string;
    method?: string;
  } = {}
) {
  const url = `http://localhost/courses/${base.course.slug}/comments${options.query ?? ""}`;
  const headers = new Headers();
  const userId = options.userId === undefined ? base.user.id : options.userId;
  if (userId !== null)
    headers.set(
      "Cookie",
      (await setCurrentUserId(new Request(url), userId)).split(";")[0]
    );
  if (options.origin) headers.set("Origin", options.origin);
  if (options.body !== undefined)
    headers.set("Content-Type", "application/json");
  return {
    request: new Request(url, {
      method: options.method ?? (options.body === undefined ? "GET" : "POST"),
      headers,
      body:
        options.body === undefined ? undefined : JSON.stringify(options.body),
    }),
    params: { slug: base.course.slug },
    context: {},
    unstable_pattern: "/courses/:slug/comments",
  };
}
describe("course comments HTTP boundary", () => {
  beforeEach(() => {
    testDb = createTestDb();
    base = seedBaseData(testDb);
  });
  afterEach(() => testDb.$client.close());
  function enroll() {
    testDb
      .insert(enrollments)
      .values({ userId: base.user.id, courseId: base.course.id })
      .run();
  }
  it("returns private, non-cacheable data only to participants", async () => {
    expect((await loader(await args({ userId: null }))).status).toBe(401);
    expect((await loader(await args())).status).toBe(403);
    enroll();
    const response = await loader(await args());
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(commentPageSchema.parse(await response.json()).items).toEqual([]);
  });
  it("validates request parameters and authentication", async () => {
    enroll();
    expect((await loader(await args({ query: "?cursor=-1" }))).status).toBe(
      400
    );
    expect((await loader(await args({ query: "?parentId=abc" }))).status).toBe(
      400
    );
    expect(
      (
        await action(
          await args({
            body: { kind: "create", body: "Hello", parentId: null },
            userId: null,
          })
        )
      ).status
    ).toBe(401);
    expect(
      (
        await action(
          await args({ body: { kind: "create", body: " ", parentId: null } })
        )
      ).status
    ).toBe(400);
    expect(
      (await action(await args({ body: { kind: "unknown" } }))).status
    ).toBe(400);
    expect(
      (
        await action(
          await args({
            body: { kind: "create", body: "Hello", parentId: null },
            origin: "https://unrelated.example",
          })
        )
      ).status
    ).toBe(403);
    expect((await action(await args({ method: "DELETE" }))).status).toBe(405);
  });
  it("publishes, reads, edits and removes with real session cookies", async () => {
    enroll();
    const created = await action(
      await args({
        body: { kind: "create", body: "Hello\nclass", parentId: null },
      })
    );
    expect(created.status).toBe(200);
    const { comment } = commentResultSchema.parse(await created.json());
    const page = commentPageSchema.parse(
      await (await loader(await args())).json()
    );
    expect(page.items[0]).toMatchObject({
      id: comment.id,
      body: "Hello\nclass",
    });
    expect(page.items[0]).not.toHaveProperty("email");
    expect(
      (
        await action(
          await args({ body: { kind: "edit", id: comment.id, body: "Edited" } })
        )
      ).status
    ).toBe(200);
    const removed = await action(
      await args({
        body: { kind: "remove", id: comment.id },
        userId: base.instructor.id,
      })
    );
    expect(
      commentResultSchema.parse(await removed.json()).comment
    ).toMatchObject({ body: null, removal: "moderator" });
    expect(
      (
        await action(
          await args({
            body: { kind: "create", body: "Late reply", parentId: comment.id },
          })
        )
      ).status
    ).toBe(409);
  });
});
