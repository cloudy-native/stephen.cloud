import { Duration } from "aws-cdk-lib";
import { UserPool, UserPoolOperation } from "aws-cdk-lib/aws-cognito";
import { Policy, PolicyStatement } from "aws-cdk-lib/aws-iam";
import { Construct } from "constructs";
import { AppConfig } from "../config";
import { RustFunction } from "./rust-function";

export interface SignUpProps {
  cfg: AppConfig;
  codeDir: string;
  userPool: UserPool;
}

/**
 * The Lambda that Cognito asks before it makes any account (services/signup): one email address has one account, and
 * while sign-ups are closed a provider's button makes none. If it fails, no account is made; sign-ins don't use it.
 */
export class SignUp extends Construct {
  constructor(scope: Construct, id: string, props: SignUpProps) {
    super(scope, id);
    const { cfg, userPool } = props;
    const handler = new RustFunction(this, "Handler", {
      codeDir: props.codeDir,
      description: `${cfg.product}: who may make an account (${cfg.name})`,
      memorySize: 256,
      // Cognito waits 5 seconds.
      timeout: Duration.seconds(5),
      logRetention: cfg.logRetention,
      environment: { SIGNUPS: cfg.signUps },
    });
    userPool.addTrigger(UserPoolOperation.PRE_SIGN_UP, handler);
    // A policy of its own: in the function's, the pool and the function would each wait for the other.
    handler.role!.attachInlinePolicy(
      new Policy(this, "Accounts", {
        statements: [
          new PolicyStatement({
            actions: ["cognito-idp:ListUsers", "cognito-idp:AdminDeleteUser"],
            resources: [userPool.userPoolArn],
          }),
        ],
      }),
    );
  }
}
