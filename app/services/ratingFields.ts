import { sql } from "drizzle-orm";
import { courseRatings } from "~/db/schema";

// Keep the outer reference qualified: Drizzle removes column qualifiers in single-table selects.
export const ratingFields = {
  averageRating: sql<
    number | null
  >`(select avg(${courseRatings.stars}) from ${courseRatings} where ${courseRatings.courseId} = "courses"."id")`,
  ratingCount: sql<number>`(select count(*) from ${courseRatings} where ${courseRatings.courseId} = "courses"."id")`,
};
