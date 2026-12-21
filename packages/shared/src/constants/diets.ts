export const ALLOWED_DIETS = ["veg", "jain", "eggetarian", "nonveg"] as const;
export type Diet = (typeof ALLOWED_DIETS)[number];
