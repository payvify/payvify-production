import type { SeedBlogLot1Article } from "./seed-blog-lot1-part1";
import { SEED_BLOG_LOT_2_PART_1 } from "./seed-blog-lot2-part1";
import { SEED_BLOG_LOT_2_PART_2 } from "./seed-blog-lot2-part2";
import { SEED_BLOG_LOT_2_PART_3 } from "./seed-blog-lot2-part3";

export const SEED_BLOG_LOT_2: SeedBlogLot1Article[] = [
  ...SEED_BLOG_LOT_2_PART_1,
  ...SEED_BLOG_LOT_2_PART_2,
  ...SEED_BLOG_LOT_2_PART_3,
];
