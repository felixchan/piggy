import { expect, type Page } from "@playwright/test";

/** Signs in as the test owner from `.env.local`; the values are never printed. */
export const signIn = async (page: Page) => {
  const email = process.env.PIGGY_TEST_OWNER_EMAIL;
  const password = process.env.PIGGY_TEST_OWNER_PASSWORD;
  if (!email || !password) throw new Error("PIGGY_TEST_OWNER_* are not set in .env.local");
  await page.goto("/");
  await expect(page).toHaveURL(/\/sign-in/);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Home" })).toBeVisible();
};
