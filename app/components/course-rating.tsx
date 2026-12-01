import { Star } from "lucide-react";

export function CourseRating({
  averageRating,
  ratingCount,
}: {
  averageRating: number | null;
  ratingCount: number;
}) {
  if (ratingCount === 0 || averageRating === null) {
    return (
      <span className="text-sm text-muted-foreground">No ratings yet</span>
    );
  }
  return (
    <span
      className="inline-flex flex-wrap items-center gap-1 text-sm"
      aria-label={`${averageRating.toFixed(1)} out of 5 stars, ${ratingCount} ${ratingCount === 1 ? "rating" : "ratings"}`}
    >
      <span className="inline-flex text-amber-500" aria-hidden="true">
        {[1, 2, 3, 4, 5].map((star) => (
          <span key={star} className="relative size-4">
            <Star className="absolute size-4" />
            <span
              className="absolute inset-y-0 left-0 overflow-hidden"
              style={{
                width: `${Math.max(0, Math.min(1, averageRating - star + 1)) * 100}%`,
              }}
            >
              <Star className="size-4 fill-current" />
            </span>
          </span>
        ))}
      </span>
      <span className="font-medium">{averageRating.toFixed(1)}</span>
      <span className="text-muted-foreground">
        ({ratingCount} {ratingCount === 1 ? "rating" : "ratings"})
      </span>
    </span>
  );
}
