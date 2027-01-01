/** Whether people sign in to this site. Without accounts each reader's practice account is kept in their own browser (device-book.ts). */
export const siteHasAccounts = () => Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL);
