/**
 * SUPPORT SERVICE — who a person should write to when something in the portal goes wrong.
 *
 * The address is not hard-coded anywhere: it is the IT stage address the Admin set in the Admin
 * console, with the Admin's own address as the fallback when IT has not been filled in, and the
 * MAIL_TO_IT environment value behind that for a portal that has never been set up. That way the
 * Contact support button always has somewhere real to send a person, and the Admin changes it in
 * one place like every other address.
 */
import { portalSettings } from '../admin/settings.service.js';

export type SupportContact = {
  /// The address to write to. Empty when nobody has set one yet, which the screen must handle.
  email: string;
  /// Which address it turned out to be, so the screen can say "your IT team" or "the administrator".
  stage: 'it' | 'admin' | 'none';
};

export const supportService = {
  async contact(): Promise<SupportContact> {
    const settings = await portalSettings();
    if (settings.recipients.it) return { email: settings.recipients.it, stage: 'it' };
    if (settings.recipients.admin) return { email: settings.recipients.admin, stage: 'admin' };
    return { email: '', stage: 'none' };
  },
};
