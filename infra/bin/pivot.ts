#!/usr/bin/env node
import { App } from "aws-cdk-lib";
import { existsSync } from "node:fs";
import path from "node:path";
import { readBuild } from "../lib/build";
import { CertStack } from "../lib/cert-stack";
import { appConfig, appDomain, authDomain, dbNames, dbSize, passkeyDomain, plan, region, signUps, stackName } from "../lib/config";
import { PivotStack } from "../lib/pivot-stack";

const app = new App();
const root = path.join(__dirname, "..", "..");
const lambdaDir = (name: string) => path.join(root, "services", "target", "lambda", name);

for (const name of ["api", "worker", "ops", "importer", "live", "signup"]) {
  if (!existsSync(path.join(lambdaDir(name), "bootstrap"))) {
    throw new Error(`Missing ${lambdaDir(name)}/bootstrap. Run: bun run build:lambdas`);
  }
}

const siteDir = path.join(root, "web", "dist");
if (!existsSync(path.join(siteDir, "index.html"))) {
  throw new Error(`Missing ${siteDir}/index.html. Run: bun run build:web`);
}

// Account comes from the CLI profile; region defaults to us-east-1.
const env = {
  account: process.env.CDK_DEFAULT_ACCOUNT,
  region: region(),
};

const name = stackName();
const domainName = appDomain();
const cfg = appConfig(name, dbSize(), dbNames(), plan(), signUps());
if (domainName) {
  new CertStack(app, `${name}-${env.region}-Cert`, {
    env: { ...env, region: "us-east-1" },
    domainName,
    authDomain: cfg.google && authDomain(domainName),
    description: `${cfg.product}: certificate for ${domainName}`,
  });
}
new PivotStack(app, name, {
  env,
  cfg,
  build: readBuild(root),
  apiCodeDir: lambdaDir("api"),
  workerCodeDir: lambdaDir("worker"),
  opsCodeDir: lambdaDir("ops"),
  importerCodeDir: lambdaDir("importer"),
  liveCodeDir: lambdaDir("live"),
  signupCodeDir: lambdaDir("signup"),
  siteDir,
  domainName,
  passkeyDomain: passkeyDomain(domainName),
  terminationProtection: true,
  description: `${cfg.product}: SPA, HTTP and WebSocket APIs, Rust Lambdas, Aurora Serverless v2, EventBridge, SQS, DynamoDB`,
});
