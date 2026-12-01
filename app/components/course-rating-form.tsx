import { useState } from "react";
import { useFetcher } from "react-router";
import { Star } from "lucide-react";
import { Button } from "~/components/ui/button";
import type { action } from "~/routes/courses.$slug";

export function CourseRatingForm({
  currentRating,
}: {
  currentRating: number | null;
}) {
  const fetcher = useFetcher<typeof action>();
  const [selected, setSelected] = useState(currentRating ?? 0);
  const pending = fetcher.state !== "idle";
  return (
    <fetcher.Form method="post" className="space-y-3 rounded-lg border p-4">
      <fieldset disabled={pending}>
        <legend className="mb-2 font-semibold">
          {currentRating === null ? "Rate this course" : "Your rating"}
        </legend>
        <div className="flex gap-2">
          {[1, 2, 3, 4, 5].map((star) => (
            <label
              key={star}
              className="cursor-pointer rounded p-1 has-focus-visible:ring-2 has-focus-visible:ring-ring"
            >
              <input
                type="radio"
                name="stars"
                value={star}
                checked={selected === star}
                onChange={() => setSelected(star)}
                required
                className="sr-only"
              />
              <span className="sr-only">
                {star} {star === 1 ? "star" : "stars"}
              </span>
              <Star
                aria-hidden="true"
                className={`size-7 ${star <= selected ? "fill-amber-500 text-amber-500" : "text-muted-foreground"}`}
              />
            </label>
          ))}
        </div>
      </fieldset>
      <Button type="submit" disabled={pending || selected === 0} size="sm">
        {pending
          ? "Saving…"
          : currentRating === null
            ? "Submit rating"
            : "Update rating"}
      </Button>
      <p role="status" className="text-sm">
        {pending
          ? ""
          : (fetcher.data?.error ??
            (fetcher.data?.success ? "Rating saved." : ""))}
      </p>
    </fetcher.Form>
  );
}
