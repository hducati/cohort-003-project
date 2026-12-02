import { z } from "zod";

export const commentBody = z
  .string()
  .trim()
  .min(1, "Write a comment.")
  .max(2000, "Use at most 2,000 characters.");
const id = z.number().int().positive();
export const commentCommand = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("create"),
    body: commentBody,
    parentId: id.nullable(),
  }),
  z.object({ kind: z.literal("edit"), body: commentBody, id }),
  z.object({ kind: z.literal("remove"), id }),
]);
export const commentSchema = z.object({
  id,
  parentId: id.nullable(),
  authorId: id,
  authorName: z.string(),
  badge: z.enum(["Instructor", "Admin"]).nullable(),
  body: z.string().nullable(),
  removal: z.enum(["author", "moderator"]).nullable(),
  createdAt: z.string(),
  editedAt: z.string().nullable(),
  replyCount: z.number(),
});
export const commentPageSchema = z.object({
  items: z.array(commentSchema),
  nextCursor: id.nullable(),
});
export const commentResultSchema = z.object({ comment: commentSchema });
export type CourseComment = z.infer<typeof commentSchema>;
export type CommentCommand = z.infer<typeof commentCommand>;
export type CommentPage = z.infer<typeof commentPageSchema>;
