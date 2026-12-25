import { emailsForOrganization } from "../auth/accounts";
import { isReservedTestAddress } from "../email/mailer";

/**
 * Sample screens belong to made-up companies, whose people all use reserved test addresses
 * (.example and the like) that can never receive mail. They show how booking works, so every page
 * marks them as samples. A company with even one real address is a real owner, and so is one whose
 * people aren't known here: a real owner's screen is never marked.
 */
export const isSampleCompany = (emails: readonly string[]) => emails.length > 0 && emails.every(isReservedTestAddress);

let companyEmails: (organizationId: string) => Promise<string[]> = (id) => emailsForOrganization(id);
/** Tests give the companies' addresses here, as the stores beside this do. */
export function setCompanyEmailsForTests(read: typeof companyEmails | null): void { companyEmails = read ?? ((id) => emailsForOrganization(id)); }

/** Which of these screens' owners are sample companies, by organization id. */
export async function sampleOwners(screens: ReadonlyArray<{ ownerOrganizationId: string }>): Promise<Set<string>> {
  const ids = [...new Set(screens.map((screen) => screen.ownerOrganizationId))];
  const checked = await Promise.all(ids.map(async (id) => [id, isSampleCompany(await companyEmails(id))] as const));
  return new Set(checked.filter(([, sample]) => sample).map(([id]) => id));
}
