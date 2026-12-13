import nodemailer from "nodemailer";
import { env } from "../config/env";
import { logger } from "./logger";

// A "transport" is the connection settings. Created once, reused.
const transporter = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: false,
});

export interface MailMessage {
    to: string;
    subject: string;
    text: string; // plain-text body
}

export async function sendMail(message: MailMessage): Promise<void> {
    await transporter.sendMail({ from: env.MAIL_FROM, ...message });
    logger.info({ to: message.to, subject: message.subject }, "email sent");
}
