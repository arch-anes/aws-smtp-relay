# AWS SES to SMTP Relay

This CDK project receives emails via AWS SES and forwards them to another SMTP server.

## Architecture

- **S3 Bucket**: Stores incoming emails temporarily
- **Lambda Function** (Node.js 26): Processes and forwards emails to SMTP server
- **SES Receipt Rule**: Triggers the workflow when emails arrive

See [ARCHITECTURE.md](ARCHITECTURE.md) for detailed architecture including bidirectional setup (inbound + outbound relay).


## Setup

Requires Node.js 24 or newer. The Lambda function is bundled and deployed automatically by CDK.

1. **Install dependencies**:
   ```bash
   npm ci
   ```

2. **Verify your domain in SES**:
   ```bash
   aws ses verify-domain-identity --domain yourdomain.com
   ```

3. **Configure DNS records**:
   
   a. **MX record**

      Add MX record pointing to SES inbound endpoint for your region:
      ```
      10 inbound-smtp.<region>.amazonaws.com
      ```
   b. **SPF record**
      
      Add TXT ``aws-ses` record with a value of:
      ```
      v=spf1 ~all
      ```
   c. **A record**
      
      Add A ``aws-ses` record indicating the subdomain `aws-ses` exists with a dummy value of:
      ```
      127.0.0.1
      ```

4. **Deploy** (for each domain):
   ```bash
   npx cdk deploy \
     -c domainName=yourdomain.com \
     -c smtpHost=smtp.yourserver.com \
     -c smtpPort=25
   ```

   **Configuration Parameters**:
   - `domainName` (required): Domain name for this relay
   - `smtpHost` (required): Target SMTP server hostname
   - `smtpPort` (required): SMTP port (25 for plain, 465/2465 for implicit TLS)
   - `smtpUser` (optional): SMTP authentication username
   - `smtpPassword` (optional): SMTP authentication password
   - `recipients` (optional): Comma-separated list of recipients to filter (e.g., "@yourdomain.com,user@example.com")
   - `retryDelaySeconds` (optional): Seconds before retry on failure (default: 90)
   - `maxRetries` (optional): Maximum retry attempts before moving to DLQ (default: 3)

   Example with all parameters:
   ```bash
   npx cdk deploy \
     -c domainName=yourdomain.com \
     -c smtpHost=smtp.yourserver.com \
     -c smtpPort=25 \
     -c smtpUser=myuser \
     -c smtpPassword=mypassword \
     -c recipients="@yourdomain.com" \
     -c retryDelaySeconds=120 \
     -c maxRetries=5
   ```

5. **Activate the rule set**:
   ```bash
   aws ses set-active-receipt-rule-set --rule-set-name email-forwarding-rules
   ```

## Multiple Domains

Deploy separate stacks for each domain:
```bash
npx cdk deploy -c domainName=domain1.com -c smtpHost=smtp1.example.com -c smtpPort=25
npx cdk deploy -c domainName=domain2.com -c smtpHost=smtp2.example.com -c smtpPort=465
```

## Retry & Error Handling

- Failed emails are automatically retried (default: 3 times with 90 second delay)
- After max retries, emails move to Dead Letter Queue (retained for 14 days)
- Check DLQ in AWS Console to investigate persistent failures



## Commands

* `npm run build`      - compile the CDK app and type-check the Lambda workspace
* `npm run typecheck`  - type-check everything without emitting files
* `npm run watch`      - watch for changes and compile
* `npm test`           - run the CDK and Lambda Jest suites
* `npx cdk deploy`     - deploy this stack (Lambda code is bundled automatically)
* `npx cdk diff`       - compare deployed stack with current state
* `npx cdk synth`      - emit the synthesized CloudFormation template
