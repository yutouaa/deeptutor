import type { PageCustomization } from "@/lib/page-customization";

/**
 * The page layout a student always gets. It is not read from the account's
 * saved customization and cannot be changed: a student's chat has no skills,
 * connectors, partners, voice or personal preferences to arrange.
 */
export const STUDENT_PAGE_CUSTOMIZATION: PageCustomization = {
  chat: {
    hidden_modes: [],
    controls: {
      skills: false,
      mcp: false,
      partners: false,
      preferences: false,
      voice: false,
      create: false,
    },
    starters: {},
  },
  learning: { hidden_features: [] },
};
