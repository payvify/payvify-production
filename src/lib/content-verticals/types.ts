import type { CitationSourceItem, FaqSchemaItem } from "../schema";
import type { GuideDifficultyLevel, GuideLearningTrack, GuideRelatedLink, GuideStepItem } from "../db";

/** The written part of a scheduled article; ids and dates are set in index.ts. */
export interface VerticalArticleBody {
  slug: string;
  title: string;
  excerpt: string;
  meta_title: string;
  meta_description: string;
  focus_keyword: string;
  category: string;
  tags: string[];
  key_takeaways: string[];
  faqs: FaqSchemaItem[];
  sources: CitationSourceItem[];
  author_name: string;
  author_role: string;
  author_bio: string;
  reviewer_name: string;
  reviewer_role: string;
  reading_time_min: number;
  schema_type: "Article" | "TechArticle";
  content: string;
}

/** The written part of a scheduled guide. */
export interface VerticalGuideBody {
  slug: string;
  title: string;
  subtitle: string;
  meta_title: string;
  meta_description: string;
  difficulty_level: GuideDifficultyLevel;
  learning_track: GuideLearningTrack;
  track_order: number;
  estimated_minutes: number;
  prerequisites: string[];
  key_takeaways: string[];
  intro_markdown: string;
  steps: GuideStepItem[];
  deep_dive_markdown: string;
  faqs: FaqSchemaItem[];
  sources: CitationSourceItem[];
  related_links: GuideRelatedLink[];
  author_name: string;
  author_role: string;
  reviewer_name: string;
  reviewer_role: string;
}

export interface ScheduledArticle extends VerticalArticleBody {
  id: string;
  /** ISO time the article goes live; it is stored as a scheduled post until then. */
  scheduled_for: string;
}

export interface ScheduledGuide extends VerticalGuideBody {
  id: string;
  scheduled_for: string;
}
