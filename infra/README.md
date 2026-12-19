# cormie.com infrastructure

AWS CDK app for the static site at https://cormie.com (www redirects to the apex).

| Stack | Region | What |
|---|---|---|
| `CormieCert` | us-east-1 | ACM certificate for `cormie.com` + `www.cormie.com` (CloudFront needs it in us-east-1) |
| `CormieWeb` | eu-west-2 | Private S3 bucket, CloudFront distribution, www→apex redirect, A/AAAA records |
| `CormieCi` | eu-west-2 | `cormie-com-deploy-role`, assumed by GitHub Actions via OIDC from `master` of `mr-sandy/cormie.com` |

Routine deploys happen in `.github/workflows/deploy.yml` on every push to `master`:
`cdk deploy --all`, build `app/`, sync `app/dist` to the bucket, invalidate CloudFront, smoke test.

```
npm ci
npm test          # stack assertions
npx cdk diff      # compare against what's deployed
```

## First deploy (one-off, from a laptop)

GitHub Actions can't deploy until `CormieCi` has created its role, so the first deploy runs locally
with admin credentials for account 828560234470. CDK is already bootstrapped in eu-west-2 and us-east-1.

1. **Remove the dead apex and www A records.** They still alias the retired
   `cormie-com-load-balancer` in eu-north-1, and CloudFormation won't create records that already exist.

   ```
   cat > /tmp/delete-old-records.json <<'EOF'
   {"Changes": [
     {"Action": "DELETE", "ResourceRecordSet": {"Name": "cormie.com.", "Type": "A", "AliasTarget": {
       "HostedZoneId": "Z23TAZ6LKFMNIO", "EvaluateTargetHealth": false,
       "DNSName": "dualstack.cormie-com-load-balancer-66839083.eu-north-1.elb.amazonaws.com."}}},
     {"Action": "DELETE", "ResourceRecordSet": {"Name": "www.cormie.com.", "Type": "A", "AliasTarget": {
       "HostedZoneId": "Z23TAZ6LKFMNIO", "EvaluateTargetHealth": false,
       "DNSName": "dualstack.cormie-com-load-balancer-66839083.eu-north-1.elb.amazonaws.com."}}}
   ]}
   EOF
   aws route53 change-resource-record-sets --hosted-zone-id Z31L1SFMV1M77M \
     --change-batch file:///tmp/delete-old-records.json
   ```

2. **Deploy the stacks.** The certificate waits for DNS validation, and the distribution takes a few minutes.

   ```
   npx cdk deploy --all
   ```

3. **Upload the site** (after this, the workflow does it):

   ```
   (cd ../app && npm ci && npm run build)
   BUCKET=$(aws cloudformation describe-stacks --stack-name CormieWeb --region eu-west-2 \
     --query "Stacks[0].Outputs[?OutputKey=='BucketName'].OutputValue" --output text)
   aws s3 sync ../app/dist/ "s3://$BUCKET/" --delete
   ```

4. Merge to `master` on GitHub. From then on every push to `master` deploys automatically.
