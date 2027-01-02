// The live articles as they were when this Studio was built (scripts/articles.mjs). The demo shows the same list: it is
// public website content.
import index from "virtual:articles";

export const ARTICLES = index.articles;
/** What is planned next: posts and channel campaigns, and the kinds of work we write about. */
export const PLAN = index.plan;
export const ARTICLES_AT = index.built_at;
export const articleBySlug = new Map(ARTICLES.map((a) => [a.slug, a]));
export const SITE = "https://www.dhitiservices.com";
export const liveUrl = (slug) => `${SITE}/blog/${slug}/`;
export const SERVICE_NAMES = { "data-back-office": "Data & Back Office Operations", "customer-support": "Customer & Process Support", "quality-audit": "Quality & Audit", "dedicated-operations": "Group & Internal Operations" };
