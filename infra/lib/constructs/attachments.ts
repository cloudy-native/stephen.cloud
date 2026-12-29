import { Duration, RemovalPolicy } from "aws-cdk-lib";
import { Rule, RuleTargetInput, Schedule } from "aws-cdk-lib/aws-events";
import { LambdaFunction } from "aws-cdk-lib/aws-events-targets";
import { BlockPublicAccess, Bucket, BucketEncryption, HttpMethods, ObjectOwnership } from "aws-cdk-lib/aws-s3";
import { Construct } from "constructs";
import { AppConfig } from "../config";
import { Database } from "./database";
import { RustFunction } from "./rust-function";

export interface AttachmentsProps {
  cfg: AppConfig;
  db: Database;
  api: RustFunction;
}

/**
 * Files on tasks (docs/design/attachments.md): a private bucket that browsers send files to and read them from with
 * addresses the API signs. The ops Lambda sweeps it each night, at the time of the nightly export so that the database
 * wakes once. A deleted or overwritten file can be brought back for 30 days, in case the database is restored to an
 * earlier day.
 */
export class Attachments extends Construct {
  readonly bucket: Bucket;
  /** Where browsers reach it, for the app's Content-Security-Policy. */
  readonly origin: string;

  constructor(scope: Construct, id: string, props: AttachmentsProps) {
    super(scope, id);
    const { cfg, db, api } = props;

    this.bucket = new Bucket(this, "Bucket", {
      versioned: true,
      encryption: BucketEncryption.S3_MANAGED,
      blockPublicAccess: BlockPublicAccess.BLOCK_ALL,
      objectOwnership: ObjectOwnership.BUCKET_OWNER_ENFORCED,
      enforceSSL: true,
      removalPolicy: RemovalPolicy.RETAIN,
      lifecycleRules: [{ noncurrentVersionExpiration: Duration.days(30), expiredObjectDeleteMarker: true }],
      // Any origin: what lets a browser in is the signed address, not where the page came from. Naming the app's own
      // would tie the bucket to the CloudFront distribution, whose headers name the bucket.
      cors: [{ allowedMethods: [HttpMethods.PUT], allowedOrigins: ["*"], allowedHeaders: ["content-type"], maxAge: 3600 }],
    });
    this.origin = `https://${this.bucket.bucketRegionalDomainName}`;

    // What the API may sign: sending and reading a file, not deleting one.
    this.bucket.grantPut(api);
    this.bucket.grantRead(api);
    api.addEnvironment("FILES_BUCKET", this.bucket.bucketName);
    this.bucket.grantRead(db.ops);
    this.bucket.grantDelete(db.ops);
    db.ops.addEnvironment("FILES_BUCKET", this.bucket.bucketName);

    new Rule(this, "Sweep", {
      description: `${cfg.name}: nightly removal of files that no task uses`,
      schedule: Schedule.cron({ minute: "0", hour: "19" }),
      targets: [
        new LambdaFunction(db.ops, {
          event: RuleTargetInput.fromObject({ action: "sweep" }),
          retryAttempts: 2,
          maxEventAge: Duration.hours(2),
        }),
      ],
    });
  }
}
