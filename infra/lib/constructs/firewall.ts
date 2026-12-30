import { CfnOutput, CfnResource, Duration, Stack } from "aws-cdk-lib";
import { Distribution } from "aws-cdk-lib/aws-cloudfront";
import { Alarm, ComparisonOperator, Metric, TreatMissingData } from "aws-cdk-lib/aws-cloudwatch";
import { SnsAction } from "aws-cdk-lib/aws-cloudwatch-actions";
import { UserPool } from "aws-cdk-lib/aws-cognito";
import { Secret } from "aws-cdk-lib/aws-secretsmanager";
import { Topic } from "aws-cdk-lib/aws-sns";
import { EmailSubscription } from "aws-cdk-lib/aws-sns-subscriptions";
import { CfnIPSet, CfnWebACL, CfnWebACLAssociation } from "aws-cdk-lib/aws-wafv2";
import { Construct } from "constructs";
import { AppConfig } from "../config";
import { RustFunction } from "./rust-function";

/** The header CloudFront adds to API calls, holding a secret the API checks (services/api/src/edge.rs). */
export const EDGE_HEADER = "x-stephen-edge";

/**
 * Where Anthropic's services call from: claude.ai connectors and cloud sessions of every customer share these
 * addresses. https://platform.claude.com/docs/en/api/ip-addresses
 */
const ANTHROPIC = ["160.79.104.0/21", "153.61.208.0/20"];

/** Requests one IP address may make in 5 minutes. */
const LIMITS = { oauth: 100, mcp: 2000, api: 2000, claude: 10_000, codes: 20, cognito: 300 };

/**
 * The share of a limit at which its alarm goes off. A rate rule's metric stays at zero until an address passes the rule's
 * limit, so nothing in it says that one is close: a second rule with this lower limit, which only counts, does.
 */
const NEAR = 0.8;

type Statement = CfnWebACL.StatementProperty;

// CloudFront decodes and tidies a path before it picks a behavior, so /%6dcp is /mcp here too.
const path = (searchString: string, positionalConstraint: "EXACTLY" | "STARTS_WITH"): Statement => ({
  byteMatchStatement: {
    fieldToMatch: { uriPath: {} },
    positionalConstraint,
    searchString,
    textTransformations: [
      { priority: 0, type: "URL_DECODE" },
      { priority: 1, type: "NORMALIZE_PATH" },
    ],
  },
});

/** The Cognito operation, which the browser names in a header, such as AWSCognitoIdentityProviderService.SignUp. */
const operation = (name: string): Statement => ({
  byteMatchStatement: {
    fieldToMatch: { singleHeader: { Name: "x-amz-target" } },
    positionalConstraint: "ENDS_WITH",
    searchString: `.${name.toLowerCase()}`,
    textTransformations: [{ priority: 0, type: "LOWERCASE" }],
  },
});

const any = (...statements: Statement[]): Statement => ({ orStatement: { statements } });

export interface FirewallProps {
  cfg: AppConfig;
  distribution: Distribution;
  userPool: UserPool;
}

/**
 * Limits on what one IP address can ask of a hosted (free) stack: a web ACL on CloudFront, and one on the user pool,
 * which browsers call directly. While sign-ups are closed the rules only count, so real use can be compared with the
 * limits; opening sign-ups makes them block. Each limit has an alarm for an address that gets close to it.
 */
export class Firewall extends Construct {
  private readonly alarms: Topic;

  constructor(scope: Construct, id: string, props: FirewallProps) {
    super(scope, id);
    const { cfg } = props;
    if (Stack.of(this).region !== "us-east-1") {
      throw new Error("A stack on the free plan must be in us-east-1: CloudFront's firewall can't be made anywhere else");
    }

    // Not encrypted with SNS's own key: CloudWatch isn't allowed to use that one.
    this.alarms = new Topic(this, "Alarms", { displayName: `${cfg.product} firewall (${cfg.name})` });
    if (cfg.alarmEmail) this.alarms.addSubscription(new EmailSubscription(cfg.alarmEmail));
    new CfnOutput(this, "AlarmTopic", { value: this.alarms.topicArn });

    const claude = new CfnIPSet(this, "Anthropic", {
      name: `${cfg.name}-anthropic`,
      scope: "CLOUDFRONT",
      ipAddressVersion: "IPV4",
      addresses: ANTHROPIC,
    });
    const fromClaude: Statement = { ipSetReferenceStatement: { arn: claude.attrArn } };
    const others = (s: Statement): Statement => ({
      andStatement: { statements: [s, { notStatement: { statement: fromClaude } }] },
    });
    const web = this.acl("Web", "CLOUDFRONT", cfg, [
      ["oauth", LIMITS.oauth, others(any(path("/oauth/register", "EXACTLY"), path("/oauth/token", "EXACTLY")))],
      ["mcp", LIMITS.mcp, others(path("/mcp", "EXACTLY"))],
      ["api", LIMITS.api, others(any(path("/info", "EXACTLY"), ...["/api/", "/.well-known/", "/hooks/"].map((p) => path(p, "STARTS_WITH"))))],
      ["claude", LIMITS.claude, fromClaude],
    ]);
    props.distribution.attachWebAclId(web.attrArn);

    const accounts = this.acl("Accounts", "REGIONAL", cfg, [
      // Each of these sends an email.
      ["codes", LIMITS.codes, any(...["SignUp", "ResendConfirmationCode", "ForgotPassword"].map(operation))],
      ["cognito", LIMITS.cognito],
    ]);
    new CfnWebACLAssociation(this, "AccountsAssociation", {
      resourceArn: props.userPool.userPoolArn,
      webAclArn: accounts.attrArn,
    });
  }

  private acl(
    id: string,
    scope: "CLOUDFRONT" | "REGIONAL",
    cfg: AppConfig,
    rules: [name: string, limit: number, only?: Statement][],
  ): CfnWebACL {
    const visibilityConfig = (metricName: string) => ({
      cloudWatchMetricsEnabled: true,
      sampledRequestsEnabled: true,
      metricName,
    });
    const name = `${cfg.name}-${id.toLowerCase()}`;
    for (const [rule, limit] of rules) this.alarm(`${id}-${rule}`, name, rule, limit, scope);
    const rate = (limit: number, scopeDownStatement?: Statement): Statement => ({
      rateBasedStatement: { aggregateKeyType: "IP", evaluationWindowSec: 300, limit, scopeDownStatement },
    });
    // First, so that a limit that blocks doesn't hide requests from them.
    const near = rules.map(([rule, limit, only], priority) => ({
      name: `${rule}-near`,
      priority,
      statement: rate(limit * NEAR, only),
      action: { count: {} },
      visibilityConfig: visibilityConfig(`${rule}-near`),
    }));
    return new CfnWebACL(this, id, {
      name,
      description: `${cfg.product} limits for each IP address: ${cfg.name}`,
      scope,
      defaultAction: { allow: {} },
      // Names the web ACL in CloudWatch, where a second stack in the account must not share it.
      visibilityConfig: visibilityConfig(name),
      customResponseBodies: {
        slow: {
          contentType: "APPLICATION_JSON",
          content: JSON.stringify({
            error: "rate_limited",
            message: "Too many requests from your network. Try again in a few minutes.",
          }),
        },
      },
      rules: [...near, ...rules.map(([rule, limit, only], i) => ({
        name: rule,
        priority: near.length + i,
        statement: rate(limit, only),
        action:
          cfg.signUps === "open"
            ? {
                block: {
                  customResponse: {
                    responseCode: 429,
                    customResponseBodyKey: "slow",
                    responseHeaders: [{ name: "retry-after", value: "300" }],
                  },
                },
              }
            : { count: {} },
        visibilityConfig: visibilityConfig(rule),
      }))],
    });
  }

  private alarm(id: string, acl: string, rule: string, limit: number, scope: "CLOUDFRONT" | "REGIONAL"): void {
    const alarm = new Alarm(this, `${id}-alarm`, {
      alarmName: `${acl}-${rule}`,
      alarmDescription:
        `An IP address made more than ${limit * NEAR} requests in 5 minutes that the ${rule} limit (${limit}) applies to. ` +
        `See its sampled requests in WAF & Shield, web ACL ${acl}, rule ${rule}-near.`,
      metric: new Metric({
        namespace: "AWS/WAFV2",
        metricName: "CountedRequests",
        // CloudFront's metrics have no Region.
        dimensionsMap: { WebACL: acl, Rule: `${rule}-near`, ...(scope === "REGIONAL" && { Region: Stack.of(this).region }) },
        statistic: "Sum",
        period: Duration.minutes(5),
      }),
      threshold: 1,
      evaluationPeriods: 1,
      comparisonOperator: ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      // WAF reports nothing at all while nothing is counted.
      treatMissingData: TreatMissingData.NOT_BREACHING,
    });
    alarm.addAlarmAction(new SnsAction(this.alarms));
  }
}

/**
 * The key a hosted stack signs agents' tokens with, so that the API can refuse a made-up one without waking the database
 * (services/db/src/token_key.rs). Replacing it ends every agent's connection.
 */
export class TokenKey extends Construct {
  constructor(scope: Construct, id: string, cfg: AppConfig, handler: RustFunction) {
    super(scope, id);
    const secret = new Secret(this, "Secret", {
      description: `${cfg.product}: signs the tokens agents use (${cfg.name})`,
      generateSecretString: { passwordLength: 64, excludePunctuation: true },
    });
    handler.addEnvironment("PIVOT_TOKEN_KEY", secret.secretValue.unsafeUnwrap());
  }
}

/**
 * The secret that proves a call came through CloudFront. API Gateway's own address can't have a firewall, so without
 * this anyone who learned it could go around the limits.
 */
export class EdgeSecret extends Construct {
  readonly value: string;

  constructor(scope: Construct, id: string, cfg: AppConfig) {
    super(scope, id);
    const secret = new Secret(this, "Secret", {
      description: `${cfg.product}: proves to the API that a call came through CloudFront (${cfg.name})`,
      generateSecretString: { passwordLength: 48, excludePunctuation: true },
    });
    // A reference that CloudFormation fills in when it deploys: the template never holds the secret.
    this.value = secret.secretValue.unsafeUnwrap();
  }

  /** Make the API insist on the secret, once CloudFront sends it everywhere. */
  requireIn(handler: RustFunction, distribution: Distribution): void {
    handler.addEnvironment("PIVOT_EDGE_SECRET", this.value);
    (handler.node.defaultChild as CfnResource).addResourceDependency(distribution.node.defaultChild as CfnResource);
  }
}
