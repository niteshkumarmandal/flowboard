import { sendMail, type MailMessage } from "../../lib/mailer";

// An email job. If sending throws, BullMQ retries with backoff.
export async function sendEmailJob(message: MailMessage): Promise<void> {
    await sendMail(message);
}
