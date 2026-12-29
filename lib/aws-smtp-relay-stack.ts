import * as path from 'node:path';
import * as cdk from 'aws-cdk-lib';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { NodejsFunction } from 'aws-cdk-lib/aws-lambda-nodejs';
import * as ses from 'aws-cdk-lib/aws-ses';
import * as actions from 'aws-cdk-lib/aws-ses-actions';
import * as sns from 'aws-cdk-lib/aws-sns';
import * as subscriptions from 'aws-cdk-lib/aws-sns-subscriptions';
import * as sqs from 'aws-cdk-lib/aws-sqs';
import * as lambdaEventSources from 'aws-cdk-lib/aws-lambda-event-sources';
import { Construct } from 'constructs';

export interface AwsSmtpRelayStackProps extends cdk.StackProps {
  domainName: string;
  smtpHost: string;
  smtpPort: string;
  smtpUser?: string;
  smtpPassword?: string;
  recipients?: string[];
  retryDelaySeconds?: number;
  maxRetries?: number;
}

export class AwsSmtpRelayStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: AwsSmtpRelayStackProps) {
    super(scope, id, props);

    const domainSafe = props.domainName.replace(/[^a-zA-Z0-9]/g, '-');

    // S3 bucket for storing incoming emails
    const emailBucket = new s3.Bucket(this, 'EmailBucket', {
      bucketName: `email-relay-${domainSafe}-${this.account}`,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
      lifecycleRules: [{
        expiration: cdk.Duration.days(30)
      }]
    });

    // Lambda function to forward emails
    const forwarderFunction = new NodejsFunction(this, 'EmailForwarder', {
      runtime: lambda.Runtime.NODEJS_26_X,
      architecture: lambda.Architecture.ARM_64,
      entry: path.resolve('lambda/index.ts'),
      handler: 'handler',
      timeout: cdk.Duration.seconds(30),
      environment: {
        DOMAIN_NAME: props.domainName,
        BUCKET_NAME: emailBucket.bucketName,
        SMTP_HOST: props.smtpHost,
        SMTP_PORT: props.smtpPort,
        SMTP_USER: props.smtpUser || '',
        SMTP_PASSWORD: props.smtpPassword || ''
      },
      bundling: {
        externalModules: ['@aws-sdk/*'],
        sourceMap: true
      }
    });

    emailBucket.grantRead(forwarderFunction);

    // DLQ for failed emails
    const dlq = new sqs.Queue(this, 'FailedEmailsDLQ', {
      queueName: `email-relay-dlq-${domainSafe}`,
      retentionPeriod: cdk.Duration.days(14)
    });

    // Queue for email processing with retry
    const emailQueue = new sqs.Queue(this, 'EmailQueue', {
      queueName: `email-relay-${domainSafe}`,
      visibilityTimeout: cdk.Duration.seconds(props.retryDelaySeconds || 90),
      deadLetterQueue: {
        queue: dlq,
        maxReceiveCount: props.maxRetries || 3
      }
    });

    // The handler forwards one email per invocation.
    forwarderFunction.addEventSource(new lambdaEventSources.SqsEventSource(emailQueue, {
      batchSize: 1
    }));

    // SES receipt rule set
    const ruleSet = new ses.ReceiptRuleSet(this, 'RuleSet', {
      receiptRuleSetName: 'email-forwarding-rules'
    });

    // SNS topic for SES notifications
    const emailTopic = new sns.Topic(this, 'EmailTopic', {
      topicName: `email-relay-${domainSafe}`
    });

    emailTopic.addSubscription(new subscriptions.SqsSubscription(emailQueue));

    // SES receipt rule
    ruleSet.addRule('ForwardRule', {
      enabled: true,
      recipients: props.recipients || [props.domainName],
      scanEnabled: true,
      actions: [
        new actions.S3({
          bucket: emailBucket,
          objectKeyPrefix: 'emails/',
          topic: emailTopic
        })
      ]
    });

    new cdk.CfnOutput(this, 'EmailBucketName', {
      value: emailBucket.bucketName
    });
  }
}
