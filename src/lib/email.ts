import "server-only";

import nodemailer, { type Transporter } from "nodemailer";

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export class EmailDeliveryError extends Error {
  constructor() {
    super("Email could not be delivered.");
    this.name = "EmailDeliveryError";
  }
}

interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  password: string;
  from: string;
}

let cachedTransporter: Transporter | undefined;
let cachedConfig: SmtpConfig | undefined;

function getSmtpConfig(): SmtpConfig {
  const host = process.env.SMTP_HOST?.trim();
  const portValue = process.env.SMTP_PORT?.trim();
  const secureValue = process.env.SMTP_SECURE?.trim().toLowerCase();
  const user = process.env.SMTP_USER?.trim();
  const password = process.env.SMTP_APP_PASSWORD?.trim();
  const from = process.env.SMTP_FROM?.trim();
  const port = Number(portValue);

  if (
    !host ||
    !portValue ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535 ||
    (secureValue !== "true" && secureValue !== "false") ||
    !user ||
    !password ||
    !from
  ) {
    throw new EmailDeliveryError();
  }

  return {
    host,
    port,
    secure: secureValue === "true",
    user,
    password,
    from,
  };
}

function getTransporter(config: SmtpConfig): Transporter {
  if (
    !cachedTransporter ||
    !cachedConfig ||
    cachedConfig.host !== config.host ||
    cachedConfig.port !== config.port ||
    cachedConfig.secure !== config.secure ||
    cachedConfig.user !== config.user ||
    cachedConfig.password !== config.password
  ) {
    cachedTransporter = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.secure,
      auth: {
        user: config.user,
        pass: config.password,
      },
    });
    cachedConfig = config;
  }

  return cachedTransporter;
}

export async function sendEmail(message: EmailMessage): Promise<void> {
  try {
    const config = getSmtpConfig();
    const transporter = getTransporter(config);

    await transporter.sendMail({
      from: config.from,
      to: message.to,
      subject: message.subject,
      html: message.html,
      text: message.text,
    });
  } catch {
    throw new EmailDeliveryError();
  }
}
