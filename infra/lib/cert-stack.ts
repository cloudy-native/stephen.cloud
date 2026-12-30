import { CfnOutput, CfnParameter, RemovalPolicy, Stack, StackProps, Tags } from "aws-cdk-lib";
import { Certificate, CertificateValidation } from "aws-cdk-lib/aws-certificatemanager";
import { HostedZone } from "aws-cdk-lib/aws-route53";
import { Construct } from "constructs";

export interface CertStackProps extends StackProps {
  /** Address of the app, such as pivot.example.com. Its zone must be on Route 53. */
  domainName: string;
  /** Cognito's address, such as auth.pivot.example.com, if people can sign in with a provider. */
  authDomain?: string;
}

/**
 * The certificate for the app's own domain. Apart from the app because
 * CloudFront only takes certificates from us-east-1, and the app can live in
 * any region. scripts/app.sh deploys it first and hands its ARN to the app.
 */
export class CertStack extends Stack {
  constructor(scope: Construct, id: string, props: CertStackProps) {
    super(scope, id, props);
    const { domainName } = props;
    const zoneId = new CfnParameter(this, "HostedZoneId", {
      type: "AWS::Route53::HostedZone::Id",
      description: `Public Route 53 zone that holds ${domainName}`,
    });
    const zone = HostedZone.fromHostedZoneAttributes(this, "Zone", { hostedZoneId: zoneId.valueAsString, zoneName: domainName });
    const cert = new Certificate(this, "Cert", { domainName, validation: CertificateValidation.fromDns(zone) });
    new CfnOutput(this, "CertificateArn", { value: cert.certificateArn });
    if (props.authDomain) {
      // One of its own: another name on the first would replace that while CloudFront uses it.
      const auth = new Certificate(this, "AuthCert", { domainName: props.authDomain, validation: CertificateValidation.fromDns(zone) });
      // This stack deploys first, so without the setting Cognito would still be using it. It costs nothing.
      auth.applyRemovalPolicy(RemovalPolicy.RETAIN);
      new CfnOutput(this, "AuthCertificateArn", { value: auth.certificateArn });
    }
    Tags.of(this).add("app", id.split("-")[0].toLowerCase());
  }
}
