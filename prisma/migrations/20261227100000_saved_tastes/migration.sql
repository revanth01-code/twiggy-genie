ALTER TABLE "User"
  ADD COLUMN "preferredSpiceLevel" INTEGER CHECK ("preferredSpiceLevel" BETWEEN 0 AND 5),
  ADD COLUMN "preferredCuisines" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "dislikedIngredients" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
