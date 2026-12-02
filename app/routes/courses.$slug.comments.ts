import { z } from "zod";
import type { Route } from "./+types/courses.$slug.comments";
import { getCurrentUserId } from "~/lib/session";
import { commentCommand } from "~/lib/comment-contract";
import { getCourseBySlug } from "~/services/courseService";
import {
  CommentError,
  listCourseComments,
  mutateCourseComment,
} from "~/services/commentService";

const pageQuery = z.object({
  parentId: z.coerce.number().int().positive().nullable(),
  cursor: z.coerce.number().int().positive().nullable(),
});
const headers = { "Cache-Control": "private, no-store" };
function failure(error: unknown) {
  if (error instanceof CommentError)
    return Response.json(
      { error: error.message },
      { status: error.status, headers }
    );
  throw error;
}
export async function loader({ request, params }: Route.LoaderArgs) {
  const course = getCourseBySlug(params.slug);
  if (!course)
    return Response.json(
      { error: "Course not found." },
      { status: 404, headers }
    );
  const query = new URL(request.url).searchParams;
  const parsed = pageQuery.safeParse({
    parentId: query.get("parentId"),
    cursor: query.get("cursor"),
  });
  if (!parsed.success)
    return Response.json(
      { error: "Invalid discussion page." },
      { status: 400, headers }
    );
  try {
    return Response.json(
      listCourseComments({
        courseId: course.id,
        userId: await getCurrentUserId(request),
        ...parsed.data,
      }),
      { headers }
    );
  } catch (error) {
    return failure(error);
  }
}
export async function action({ request, params }: Route.ActionArgs) {
  if (request.method !== "POST")
    return Response.json(
      { error: "Method not allowed." },
      { status: 405, headers }
    );
  const origin = request.headers.get("Origin");
  if (origin && origin !== new URL(request.url).origin)
    return Response.json(
      { error: "Invalid request origin." },
      { status: 403, headers }
    );
  const userId = await getCurrentUserId(request);
  if (userId === null)
    return Response.json(
      { error: "Sign in to join the discussion." },
      { status: 401, headers }
    );
  const course = getCourseBySlug(params.slug);
  if (!course)
    return Response.json(
      { error: "Course not found." },
      { status: 404, headers }
    );
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json(
      { error: "Invalid comment." },
      { status: 400, headers }
    );
  }
  const parsed = commentCommand.safeParse(body);
  if (!parsed.success)
    return Response.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid comment." },
      { status: 400, headers }
    );
  try {
    return Response.json(
      mutateCourseComment({
        courseId: course.id,
        userId,
        command: parsed.data,
      }),
      { headers }
    );
  } catch (error) {
    return failure(error);
  }
}
