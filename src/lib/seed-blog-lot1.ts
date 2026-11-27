import {
  SEED_BLOG_LOT_1_PART_1,
  type SeedBlogLot1Article,
} from "./seed-blog-lot1-part1";
import { SEED_BLOG_LOT_1_PART_2 } from "./seed-blog-lot1-part2";
import { SEED_BLOG_LOT_1_PART_3 } from "./seed-blog-lot1-part3";

export type { SeedBlogLot1Article };

export const SEED_BLOG_LOT_1: SeedBlogLot1Article[] = [
  ...SEED_BLOG_LOT_1_PART_1,
  ...SEED_BLOG_LOT_1_PART_2,
  ...SEED_BLOG_LOT_1_PART_3,
];
