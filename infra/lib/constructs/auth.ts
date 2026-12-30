import { CfnOutput, Duration, RemovalPolicy, SecretValue, Stack } from "aws-cdk-lib";
import {
  AccountRecovery,
  CfnManagedLoginBranding,
  FeaturePlan,
  ManagedLoginVersion,
  Mfa,
  OAuthScope,
  PasskeyUserVerification,
  ProviderAttribute,
  UserPool,
  UserPoolClient,
  UserPoolClientIdentityProvider,
  UserPoolDomain,
  UserPoolEmail,
  UserPoolIdentityProviderGoogle,
} from "aws-cdk-lib/aws-cognito";
import { ICertificate } from "aws-cdk-lib/aws-certificatemanager";
import { Construct } from "constructs";
import { AppConfig, GoogleClient } from "../config";
import { RustFunction } from "./rust-function";

export interface AuthProps {
  cfg: AppConfig;
  api: RustFunction;
  /** Host the SPA is served from (own domain, else CloudFront's). */
  webDomain: string;
  /** The passkey relying party: `webDomain` unless a parent of it is given. Changing it strands existing passkeys. */
  passkeyDomain?: string;
  /** Cognito's own address, for signing in with a provider. The certificate must be in us-east-1. */
  authDomain?: { name: string; certificate: ICertificate };
}

/**
 * Cognito user pool + public SPA client. Essentials plan: needed for passkeys
 * (choice-based USER_AUTH sign-in); 10k MAU/month free, so idle cost is $0.
 * MFA is optional TOTP: Cognito rejects passwordless first factors when MFA is
 * required, and a user-verified passkey already counts as two factors.
 */
export class Auth extends Construct {
  readonly userPool: UserPool;
  readonly client: UserPoolClient;
  /** With `authDomain`: what its DNS records point at. */
  readonly domain?: UserPoolDomain;

  constructor(scope: Construct, id: string, props: AuthProps) {
    super(scope, id);
    const { cfg } = props;

    this.userPool = new UserPool(this, "Users", {
      userPoolName: cfg.name,
      featurePlan: FeaturePlan.ESSENTIALS,
      // Closed, Cognito itself refuses SignUp, so nothing in the browser can get around it. Invited accounts still work.
      selfSignUpEnabled: cfg.signUps === "open",
      userInvitation: {
        emailSubject: "Your Stephen account",
        emailBody: `You can now sign in to Stephen at https://${props.webDomain}<br><br>Email: {username}<br>Temporary password: {####}<br><br>It works for 7 days. You choose your own when you sign in.`,
      },
      ...(cfg.mailFrom && {
        email: UserPoolEmail.withSES({
          fromEmail: cfg.mailFrom,
          fromName: cfg.product,
          sesRegion: Stack.of(this).region,
          sesVerifiedDomain: cfg.mailFrom.split("@")[1],
        }),
      }),
      signInAliases: { email: true },
      autoVerify: { email: true },
      keepOriginal: { email: true },
      standardAttributes: { email: { required: true, mutable: true } },
      passwordPolicy: {
        minLength: 12,
        requireLowercase: true,
        requireUppercase: true,
        requireDigits: true,
        requireSymbols: false,
      },
      accountRecovery: AccountRecovery.EMAIL_ONLY,
      mfa: Mfa.OPTIONAL,
      mfaSecondFactor: { otp: true, sms: false },
      signInPolicy: { allowedFirstAuthFactors: { password: true, passkey: true } },
      passkeyRelyingPartyId: props.passkeyDomain ?? props.webDomain,
      passkeyUserVerification: PasskeyUserVerification.REQUIRED,
      deletionProtection: true,
      removalPolicy: RemovalPolicy.RETAIN,
    });

    const google = cfg.google && props.authDomain ? this.google(cfg.google) : undefined;
    // Public browser client: no secret. USER_AUTH for passkeys; SRP for passwords.
    this.client = this.userPool.addClient("Spa", {
      userPoolClientName: `${cfg.name}-spa`,
      generateSecret: false,
      // Custom UI calls the Cognito API directly: no hosted UI, no OAuth redirects but for a provider's sign-in.
      ...(google
        ? {
            // Google alone: Cognito's own page then offers no password form. This doesn't limit the API.
            supportedIdentityProviders: [UserPoolClientIdentityProvider.GOOGLE],
            oAuth: {
              flows: { authorizationCodeGrant: true },
              scopes: [OAuthScope.OPENID, OAuthScope.EMAIL],
              callbackUrls: [`https://${props.webDomain}/oauth/callback`],
              logoutUrls: [`https://${props.webDomain}/oauth/signed-out`],
            },
          }
        : { disableOAuth: true }),
      authFlows: { user: true, userSrp: true },
      preventUserExistenceErrors: true,
      enableTokenRevocation: true,
      accessTokenValidity: Duration.minutes(60),
      idTokenValidity: Duration.minutes(60),
      refreshTokenValidity: Duration.days(30),
    });

    if (google) this.client.node.addDependency(google);
    if (google && props.authDomain) {
      this.domain = this.userPool.addDomain("Domain", {
        customDomain: { domainName: props.authDomain.name, certificate: props.authDomain.certificate },
        // The classic one ignores `prompt`, with which the app has Google ask which account to use.
        managedLoginVersion: ManagedLoginVersion.NEWER_MANAGED_LOGIN,
      });
      // The app goes straight to the provider, so people see Cognito's page only if something is wrong there.
      new CfnManagedLoginBranding(this, "Branding", {
        userPoolId: this.userPool.userPoolId,
        clientId: this.client.userPoolClientId,
        useCognitoProvidedValues: true,
      });
    }

    // People delete their own account in Settings; nothing else about accounts goes through the API.
    this.userPool.grant(props.api, "cognito-idp:AdminDeleteUser");
    props.api.addEnvironment("USER_POOL_ID", this.userPool.userPoolId);

    new CfnOutput(this, "UserPoolId", { value: this.userPool.userPoolId });
    new CfnOutput(this, "UserPoolClientId", { value: this.client.userPoolClientId });
  }
  private google({ secret, version }: GoogleClient): UserPoolIdentityProviderGoogle {
    const field = (jsonField: string) => SecretValue.secretsManager(secret, { jsonField, versionId: version });
    return new UserPoolIdentityProviderGoogle(this, "Google", {
      userPool: this.userPool,
      // References that CloudFormation fills in when it deploys: the template never holds them.
      clientId: field("client_id").unsafeUnwrap(),
      clientSecretValue: field("client_secret"),
      scopes: ["openid", "email"],
      // email_verified decides whether the address counts, in services/signup and in the API.
      attributeMapping: { email: ProviderAttribute.GOOGLE_EMAIL, emailVerified: ProviderAttribute.GOOGLE_EMAIL_VERIFIED },
    });
  }
}
