import { useEffect, useId, useState } from "react";
import { Link } from "react-router";
import { z } from "zod";
import { Button } from "~/components/ui/button";
import {
  commentPageSchema,
  commentResultSchema,
  type CommentCommand,
  type CourseComment,
  type CommentPage,
} from "~/lib/comment-contract";

type Access = { canRead: boolean; canWrite: boolean; canModerate: boolean };
type Context = { endpoint: string; userId: number; access: Access };
const errorSchema = z.object({ error: z.string() });
async function requestJson(
  url: string,
  options?: RequestInit
): Promise<unknown> {
  const response = await fetch(url, options);
  const result: unknown = await response.json();
  if (!response.ok)
    throw new Error(
      errorSchema.safeParse(result).data?.error ??
        "Unable to update the discussion. Please try again."
    );
  return result;
}
async function mutate(endpoint: string, command: CommentCommand) {
  return commentResultSchema.parse(
    await requestJson(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(command),
    })
  ).comment;
}
function message(error: unknown) {
  return error instanceof Error
    ? error.message
    : "Something went wrong. Please try again.";
}
function useCommentPage(endpoint: string, parentId: number | null) {
  const [page, setPage] = useState<CommentPage>({
    items: [],
    nextCursor: null,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  function url(cursor: number | null) {
    const query = new URLSearchParams();
    if (parentId !== null) query.set("parentId", String(parentId));
    if (cursor !== null) query.set("cursor", String(cursor));
    return `${endpoint}?${query}`;
  }
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    const query = parentId === null ? "" : `?parentId=${parentId}`;
    requestJson(`${endpoint}${query}`, { signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted)
          setPage(commentPageSchema.parse(result));
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) setError(message(cause));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [endpoint, parentId, retry]);
  async function loadMore() {
    if (loading || page.nextCursor === null) return;
    setLoading(true);
    setError("");
    try {
      const next = commentPageSchema.parse(
        await requestJson(url(page.nextCursor))
      );
      setPage((previous) => ({
        ...next,
        items: [
          ...previous.items,
          ...next.items.filter(
            (item) =>
              !previous.items.some((existing) => existing.id === item.id)
          ),
        ],
      }));
    } catch (cause) {
      setError(message(cause));
    } finally {
      setLoading(false);
    }
  }
  function update(comment: CourseComment) {
    setPage((previous) => ({
      ...previous,
      items: previous.items.map((item) =>
        item.id === comment.id ? comment : item
      ),
    }));
  }
  function prepend(comment: CourseComment) {
    setPage((previous) => ({
      ...previous,
      items: [comment, ...previous.items],
    }));
  }
  return {
    ...page,
    loading,
    error,
    loadMore,
    update,
    prepend,
    retry: () => setRetry((value) => value + 1),
  };
}
function Editor({
  label,
  initial = "",
  submitLabel,
  onSave,
  onCancel,
}: {
  label: string;
  initial?: string;
  submitLabel: string;
  onSave: (body: string) => Promise<void>;
  onCancel?: () => void;
}) {
  const id = useId();
  const [body, setBody] = useState(initial);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  return (
    <form
      className="space-y-2"
      onSubmit={async (event) => {
        event.preventDefault();
        if (pending) return;
        setPending(true);
        setError("");
        try {
          await onSave(body);
          setBody("");
        } catch (cause) {
          setError(message(cause));
        } finally {
          setPending(false);
        }
      }}
    >
      <label htmlFor={id} className="block text-sm font-medium">
        {label}
      </label>
      <textarea
        id={id}
        value={body}
        onChange={(event) => setBody(event.target.value)}
        required
        maxLength={2000}
        rows={3}
        disabled={pending}
        aria-describedby={`${id}-count`}
        className="w-full resize-y rounded-md border bg-background px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50"
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" disabled={pending || !body.trim()}>
          {pending ? "Saving…" : submitLabel}
        </Button>
        {onCancel && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={pending}
            onClick={onCancel}
          >
            Cancel
          </Button>
        )}
        <span
          id={`${id}-count`}
          className="ml-auto text-xs text-muted-foreground"
        >
          {body.length}/2,000
        </span>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </form>
  );
}
function CommentItem({
  comment,
  context,
  onChange,
}: {
  comment: CourseComment;
  context: Context;
  onChange: (comment: CourseComment) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const own = comment.authorId === context.userId;
  return (
    <article className="min-w-0 space-y-3 rounded-lg border p-4">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
        <span className="font-semibold">{comment.authorName}</span>
        {comment.badge && (
          <span className="rounded bg-muted px-2 py-0.5 text-xs">
            {comment.badge}
          </span>
        )}
        <time
          dateTime={comment.createdAt}
          className="text-xs text-muted-foreground"
        >
          {comment.createdAt.slice(0, 16).replace("T", " ")} UTC
        </time>
        {comment.editedAt && (
          <span className="text-xs text-muted-foreground">(edited)</span>
        )}
      </div>
      {comment.removal !== null ? (
        <p className="text-sm italic text-muted-foreground">
          {comment.removal === "author"
            ? "Comment deleted."
            : "Comment removed by moderation."}
        </p>
      ) : editing && context.access.canWrite ? (
        <Editor
          label="Edit comment"
          initial={comment.body ?? ""}
          submitLabel="Save changes"
          onCancel={() => setEditing(false)}
          onSave={async (body) => {
            onChange(
              await mutate(context.endpoint, {
                kind: "edit",
                id: comment.id,
                body,
              })
            );
            setEditing(false);
          }}
        />
      ) : (
        <p className="whitespace-pre-wrap break-words text-sm [overflow-wrap:anywhere]">
          {comment.body}
        </p>
      )}
      {comment.removal === null && !editing && (
        <div className="flex gap-2">
          {own && context.access.canWrite && (
            <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>
              Edit
            </Button>
          )}
          {(own || context.access.canModerate) && (
            <Button
              variant="ghost"
              size="sm"
              disabled={pending}
              onClick={async () => {
                if (
                  !window.confirm(
                    own
                      ? "Delete this comment? Existing replies will be preserved."
                      : "Remove this comment? Existing replies will be preserved."
                  )
                )
                  return;
                setPending(true);
                setError("");
                try {
                  onChange(
                    await mutate(context.endpoint, {
                      kind: "remove",
                      id: comment.id,
                    })
                  );
                } catch (cause) {
                  setError(message(cause));
                } finally {
                  setPending(false);
                }
              }}
            >
              {pending ? "Removing…" : own ? "Delete" : "Remove"}
            </Button>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </article>
  );
}
function PageControls({ page }: { page: ReturnType<typeof useCommentPage> }) {
  return (
    <div className="space-y-2">
      {page.loading && (
        <p role="status" className="text-sm text-muted-foreground">
          Loading discussion…
        </p>
      )}
      {page.error && (
        <p role="alert" className="text-sm text-destructive">
          {page.error}
        </p>
      )}
      {page.nextCursor !== null ? (
        <Button
          variant="outline"
          size="sm"
          disabled={page.loading}
          onClick={page.loadMore}
        >
          {page.error ? "Try again" : "Load more"}
        </Button>
      ) : (
        page.error && (
          <Button variant="outline" size="sm" onClick={page.retry}>
            Try again
          </Button>
        )
      )}
    </div>
  );
}
function Replies({
  parent,
  context,
  onReply,
}: {
  parent: CourseComment;
  context: Context;
  onReply: () => void;
}) {
  const page = useCommentPage(context.endpoint, parent.id);
  const [posted, setPosted] = useState<CourseComment[]>([]);
  const extra = posted.filter(
    (item) => !page.items.some((loaded) => loaded.id === item.id)
  );
  const change = (comment: CourseComment) => {
    page.update(comment);
    setPosted((previous) =>
      previous.map((item) => (item.id === comment.id ? comment : item))
    );
  };
  return (
    <div className="ml-3 space-y-3 border-l pl-3 sm:ml-6 sm:pl-4">
      {page.items.map((reply) => (
        <CommentItem
          key={reply.id}
          comment={reply}
          context={context}
          onChange={change}
        />
      ))}
      <PageControls page={page} />
      {extra.map((reply) => (
        <CommentItem
          key={reply.id}
          comment={reply}
          context={context}
          onChange={change}
        />
      ))}
      {context.access.canWrite &&
        parent.removal === null &&
        !page.loading &&
        !page.error && (
          <Editor
            label="Write a reply"
            submitLabel="Post reply"
            onSave={async (body) => {
              const reply = await mutate(context.endpoint, {
                kind: "create",
                parentId: parent.id,
                body,
              });
              setPosted((previous) => [...previous, reply]);
              onReply();
            }}
          />
        )}
    </div>
  );
}
function Thread({
  comment,
  context,
  onChange,
}: {
  comment: CourseComment;
  context: Context;
  onChange: (comment: CourseComment) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const repliesId = useId();
  return (
    <div className="space-y-3">
      <CommentItem comment={comment} context={context} onChange={onChange} />
      {(comment.replyCount > 0 ||
        (context.access.canWrite && comment.removal === null)) && (
        <Button
          variant="ghost"
          size="sm"
          aria-expanded={expanded}
          aria-controls={repliesId}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded
            ? "Hide replies"
            : comment.replyCount > 0
              ? `View replies (${comment.replyCount})`
              : "Reply"}
        </Button>
      )}
      {expanded && (
        <div id={repliesId}>
          <Replies
            parent={comment}
            context={context}
            onReply={() =>
              onChange({ ...comment, replyCount: comment.replyCount + 1 })
            }
          />
        </div>
      )}
      {comment.removal !== null && (
        <p className="text-xs text-muted-foreground">
          This conversation is closed to new replies.
        </p>
      )}
    </div>
  );
}
function Discussion({ context }: { context: Context }) {
  const page = useCommentPage(context.endpoint, null);
  return (
    <div className="space-y-5">
      {context.access.canWrite ? (
        !page.loading &&
        !page.error && (
          <Editor
            label="Ask a question or share an experience"
            submitLabel="Post comment"
            onSave={async (body) => {
              page.prepend(
                await mutate(context.endpoint, {
                  kind: "create",
                  parentId: null,
                  body,
                })
              );
            }}
          />
        )
      ) : (
        <p className="text-sm text-muted-foreground">
          This course is archived. The discussion is read-only; existing
          comments can still be deleted or moderated.
        </p>
      )}
      {!page.loading && !page.error && page.items.length === 0 && (
        <p className="text-sm text-muted-foreground">
          No comments yet.
          {context.access.canWrite ? " Start the conversation!" : ""}
        </p>
      )}
      {page.items.map((comment) => (
        <Thread
          key={comment.id}
          comment={comment}
          context={context}
          onChange={page.update}
        />
      ))}
      <PageControls page={page} />
    </div>
  );
}
export function CourseComments({
  slug,
  userId,
  access,
}: {
  slug: string;
  userId: number | null;
  access: Access;
}) {
  return (
    <section
      className="mt-10 space-y-4"
      aria-labelledby="course-comments-heading"
    >
      <h2 id="course-comments-heading" className="text-2xl font-bold">
        Comments
      </h2>
      <p className="text-sm text-muted-foreground">
        Ask questions and exchange experiences with your course community.
      </p>
      {access.canRead && userId !== null ? (
        <Discussion
          context={{
            endpoint: `/courses/${encodeURIComponent(slug)}/comments`,
            userId,
            access,
          }}
        />
      ) : (
        <div className="rounded-lg border bg-muted/50 p-4 text-sm">
          {userId === null ? (
            <Link
              className="underline"
              to={`/login?redirectTo=${encodeURIComponent(`/courses/${slug}`)}`}
            >
              Sign in to access the course discussion.
            </Link>
          ) : (
            <Link className="underline" to={`/courses/${slug}/purchase`}>
              Enroll in this course to read and join the discussion.
            </Link>
          )}
        </div>
      )}
    </section>
  );
}
