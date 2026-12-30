import { Duration } from "aws-cdk-lib";
import { RetentionDays } from "aws-cdk-lib/aws-logs";

type Env = Record<string, string | undefined>;

/** A setting from infra/.env: STEPHEN_<name>, or PIVOT_<name>, what it was called before the product was Stephen. */
function setting(env: Env, name: string): string | undefined {
  return (env[`STEPHEN_${name}`] ?? env[`PIVOT_${name}`])?.trim();
}

/** The app's region: STEPHEN_REGION, or us-east-1. */
export function region(env: Env = process.env): string {
  return setting(env, "REGION") || "us-east-1";
}

/** Fixed when the cluster is created: a different value makes CloudFormation replace it with an empty one. */
export interface DbNames {
  name: string;
  admin: string;
}

/** The names a live stack's database has, which scripts/app.sh looks up, or those of a new one. */
export function dbNames(env: Env = process.env): DbNames {
  return { name: env.PIVOT_DB_NAME || "pivot", admin: env.PIVOT_DB_ADMIN || "pivot_admin" };
}

interface DbCapacity {
  maxAcu: number;
  autoPause: Duration;
}

/**
 * Aurora Serverless v2 sizes. All pause compute at 0 ACU when idle (~15 s resume); they differ in how far they
 * scale up and how long they wait before pausing. Changing size updates the cluster in place.
 * nano is the least Aurora accepts: a maximum of 1 ACU and 5 minutes to pause.
 */
const DB_SIZES = {
  nano: { maxAcu: 1, autoPause: Duration.minutes(5) },
  small: { maxAcu: 2, autoPause: Duration.minutes(15) },
  large: { maxAcu: 4, autoPause: Duration.minutes(30) },
} satisfies Record<string, DbCapacity>;

export type DbSize = keyof typeof DB_SIZES;

/**
 * Who the stack is for. `own`: your own stack, no quotas. `free`: a hosted trial that strangers sign up to, with
 * quotas per workspace (services/db/migrations/0020_limits.sql), a per-token limit on agent calls, no Jira import or
 * GitHub, a cap on how many Lambdas run at once, a firewall (constructs/firewall.ts), and exports kept 35 days.
 */
export type Plan = "own" | "free";

/** Whether strangers can make an account themselves. `closed`: only people the owner invites (`bun run ops invite`). */
export type SignUps = "closed" | "open";

/** One configuration for every deployment: a copy to try things on is the same app under another stack name. */
export interface AppConfig {
  /** The stack's name in lower case: prefixes the names AWS wants unique per region or account. */
  name: string;
  /** The product's name in descriptions people see in the AWS console: a stack from before it was Stephen keeps its own. */
  product: string;
  logRetention: RetentionDays;
  plan: Plan;
  signUps: SignUps;
  /** Cognito's mail comes from this address, through SES; unset: from Cognito's own, about 50 a day. */
  mailFrom?: string;
  /** Gets the firewall's alarms, on the free plan; unset: they show in CloudWatch only. */
  alarmEmail?: string;
  /** Sign in with Google. Only a hosted stack has it. */
  google?: GoogleClient;
  /** At most this many API Lambdas at once (each makes Data API calls); unset: the account's pool, or its limit is too low. */
  apiConcurrency?: number;
  /** HTTP API default-route throttle: caps runaway cost and abuse. */
  apiThrottle: { rateLimit: number; burstLimit: number };
  apiMemoryMb: number;
  apiTimeout: Duration;
  /** backupDays: automated snapshots and point-in-time restore (35 is the max). */
  db: DbCapacity & DbNames & { backupDays: number };
  /** Nightly JSON exports: days kept, and days a replaced or deleted version is kept. */
  exports: { keepDays: number; noncurrentDays: number };
}

/**
 * The stack to deploy: STEPHEN_STACK, or "Stephen". Another name is a separate copy with its own data. A stack made
 * before the product was called Stephen is named Pivot, and its owner sets that in infra/.env.
 */
export function stackName(env: Env = process.env): string {
  const name = setting(env, "STACK") || "Stephen";
  if (!/^(Stephen|Pivot)(-[A-Za-z0-9]+)*$/.test(name) || name.length > 30) {
    throw new Error(`STEPHEN_STACK must be Stephen or start with "Stephen-", such as Stephen-test, not "${name}"`);
  }
  return name;
}

/**
 * The app's own address, from STEPHEN_DOMAIN (kept in infra/.env). Unset, empty
 * or "none": the app answers on its CloudFront address.
 */
export function appDomain(env: Env = process.env): string | undefined {
  const domain = setting(env, "DOMAIN")?.toLowerCase();
  if (!domain || domain === "none") return undefined;
  if (!/^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(domain)) {
    throw new Error(`STEPHEN_DOMAIN must be a bare domain such as stephen.example.com, not "${domain}"`);
  }
  return domain;
}

/**
 * The domain passkeys belong to, from STEPHEN_PASSKEY_DOMAIN: the app's address or a parent of it, so that one passkey can
 * serve every address under that parent. Unset, empty or "none": the app's address alone.
 */
export function passkeyDomain(app: string | undefined, env: Env = process.env): string | undefined {
  const domain = setting(env, "PASSKEY_DOMAIN")?.toLowerCase();
  if (!domain || domain === "none") return undefined;
  if (!domain.includes(".") || !app || (app !== domain && !app.endsWith(`.${domain}`))) {
    throw new Error(`STEPHEN_PASSKEY_DOMAIN must be STEPHEN_DOMAIN (${app ?? "not set"}) or a parent of it, not "${domain}"`);
  }
  return domain;
}

/** The database's size: STEPHEN_DB_SIZE, or "large". */
export function dbSize(env: Env = process.env): DbSize {
  const size = setting(env, "DB_SIZE")?.toLowerCase() || "large";
  if (!Object.hasOwn(DB_SIZES, size)) {
    throw new Error(`STEPHEN_DB_SIZE must be ${Object.keys(DB_SIZES).join(", ")}, not "${size}"`);
  }
  return size as DbSize;
}

/** The stack's plan: STEPHEN_PLAN, or "own". */
export function plan(env: Env = process.env): Plan {
  const p = setting(env, "PLAN")?.toLowerCase() || "own";
  if (p !== "own" && p !== "free") throw new Error(`STEPHEN_PLAN must be own or free, not "${p}"`);
  return p;
}

/** Who can make an account: STEPHEN_SIGNUPS, or "closed", whatever the plan. */
export function signUps(env: Env = process.env): SignUps {
  const s = setting(env, "SIGNUPS")?.toLowerCase() || "closed";
  if (s !== "closed" && s !== "open") throw new Error(`STEPHEN_SIGNUPS must be closed or open, not "${s}"`);
  return s;
}

/**
 * The address account mail comes from: STEPHEN_MAIL_FROM. What follows the @ must be a domain verified in SES, in the
 * stack's account and region. Unset or "none": Cognito's own sender.
 */
export function mailFrom(env: Env = process.env): string | undefined {
  return address(env, "STEPHEN_MAIL_FROM");
}

/** Who gets the firewall's alarms on a free stack: STEPHEN_ALARM_EMAIL. Unset or "none": nobody is mailed. */
export function alarmEmail(env: Env = process.env): string | undefined {
  return address(env, "STEPHEN_ALARM_EMAIL");
}

function address(env: Env, name: string): string | undefined {
  const value = env[name]?.trim().toLowerCase();
  if (!value || value === "none") return undefined;
  if (!/^[a-z0-9._+-]+@([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(value)) {
    throw new Error(`${name} must be an address such as hello@example.com, not "${value}"`);
  }
  return value;
}

/** The secret in AWS Secrets Manager with the OAuth client that Google gave us: `{"client_id": …, "client_secret": …}`. */
export interface GoogleClient {
  secret: string;
  /** The version to deploy. Without it CloudFormation wouldn't notice that the secret changed. scripts/app.sh finds it. */
  version?: string;
}

/** Sign in with Google: STEPHEN_GOOGLE_SECRET names the secret. Unset or "none": email and passkeys alone. */
export function googleClient(env: Env = process.env): GoogleClient | undefined {
  const secret = env.STEPHEN_GOOGLE_SECRET?.trim();
  if (!secret || secret === "none") return undefined;
  if (!/^[A-Za-z0-9/_+=.@-]+$/.test(secret)) {
    throw new Error(`STEPHEN_GOOGLE_SECRET must be the name of a secret in Secrets Manager, not "${secret}"`);
  }
  return { secret, version: env.PIVOT_GOOGLE_SECRET_VERSION || undefined };
}

/** Cognito's own address, where people come back from a provider. Only a stack with provider sign-in has one. */
export const authDomain = (app: string): string => `auth.${app}`;

/** Whether a free stack may reserve Lambdas for its API. scripts/app.sh says no in an account whose limit is too low. */
export function reserveApi(env: Env = process.env): boolean {
  return env.PIVOT_API_RESERVE !== "none";
}

export function appConfig(
  stack: string,
  size: DbSize = "large",
  names = dbNames(),
  p: Plan = "own",
  s: SignUps = "closed",
  reserve = reserveApi(),
  from = mailFrom(),
  alarms = alarmEmail(),
  google = googleClient(),
): AppConfig {
  const free = p === "free";
  return {
    name: stack.toLowerCase(),
    product: stack.split("-")[0],
    plan: p,
    signUps: s,
    mailFrom: from,
    alarmEmail: alarms,
    google,
    apiConcurrency: free && reserve ? 20 : undefined,
    logRetention: RetentionDays.THREE_MONTHS,
    apiThrottle: { rateLimit: 100, burstLimit: 200 },
    apiMemoryMb: 512,
    // Long enough to wait out a database resume for agents (mcp.rs); API Gateway gives up at 30.
    apiTimeout: Duration.seconds(29),
    db: { ...DB_SIZES[size], ...names, backupDays: 35 },
    // A hosted stack keeps other people's data no longer than Aurora's own backups do.
    exports: { keepDays: free ? 35 : 365, noncurrentDays: free ? 7 : 30 },
  };
}
