import { describe, expect, it, vi } from "vitest";
import plan from "../../../../content/calendar.json";
import { ContentCalendarService } from "./services/ContentCalendarService";

vi.mock("@/server/features/keywords/services/KeywordResearchService", () => ({
  KeywordResearchService: {
    exportSavedKeywords: async () => ({ rows: [] }),
  },
}));

// content/calendar.json is edited by hand, and by agents whenever a post is
// merged. Catch a broken entry here instead of on the calendar page.
describe("content/calendar.json", () => {
  it("loads, with a real day for every post and one entry per slug", async () => {
    const result = await ContentCalendarService.getCalendar({
      projectId: "p1",
      projectDomain: plan.domain,
    });

    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.posts).toHaveLength(plan.posts.length);
    for (const post of result.posts) {
      const day = new Date(`${post.date}T00:00:00Z`);
      expect(day.toISOString().slice(0, 10), post.slug).toBe(post.date);
    }
    const slugs = result.posts.map((post) => post.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
  });
});
