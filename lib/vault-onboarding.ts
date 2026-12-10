/**
 * Pseudo-customer in the vault that holds documents for clients still being onboarded (no
 * customer ID yet). Inside each financial year it has one folder per client, named after it.
 * Kept out of lib/vault.ts (server-only) so client pages can use it too.
 */
export const ONBOARDING_ID = "ONBOARDING"
export const ONBOARDING_LABEL = "Onboarding Clients"
