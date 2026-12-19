import { CfnOutput, Stack, type StackProps } from 'aws-cdk-lib';
import type { Distribution } from 'aws-cdk-lib/aws-cloudfront';
import { Effect, FederatedPrincipal, PolicyStatement, Role } from 'aws-cdk-lib/aws-iam';
import type { Bucket } from 'aws-cdk-lib/aws-s3';
import type { Construct } from 'constructs';

export const DEPLOY_ROLE_NAME = 'cormie-com-deploy-role';

export interface CiStackProps extends StackProps {
  githubRepo: string;
  deployBranch: string;
  bucket: Bucket;
  distribution: Distribution;
}

// Role that GitHub Actions assumes (via OIDC, no stored keys) to deploy from the deploy branch.
export class CiStack extends Stack {
  readonly deployRole: Role;

  constructor(scope: Construct, id: string, props: CiStackProps) {
    super(scope, id, props);

    // The account already has the GitHub OIDC provider (created for gigbuddy); import it.
    const providerArn = `arn:aws:iam::${this.account}:oidc-provider/token.actions.githubusercontent.com`;

    this.deployRole = new Role(this, 'DeployRole', {
      roleName: DEPLOY_ROLE_NAME,
      assumedBy: new FederatedPrincipal(
        providerArn,
        {
          StringEquals: {
            'token.actions.githubusercontent.com:aud': 'sts.amazonaws.com',
            'token.actions.githubusercontent.com:sub': `repo:${props.githubRepo}:ref:refs/heads/${props.deployBranch}`,
          },
        },
        'sts:AssumeRoleWithWebIdentity',
      ),
    });

    // cdk deploy: assume the CDK bootstrap roles in each region, as a developer machine would.
    this.deployRole.addToPolicy(
      new PolicyStatement({
        effect: Effect.ALLOW,
        actions: ['sts:AssumeRole'],
        resources: [`arn:aws:iam::${this.account}:role/cdk-hnb659fds-*-role-${this.account}-*`],
      }),
    );

    // Site upload (aws s3 sync --delete)
    this.deployRole.addToPolicy(
      new PolicyStatement({
        effect: Effect.ALLOW,
        actions: ['s3:ListBucket', 's3:GetObject', 's3:PutObject', 's3:DeleteObject'],
        resources: [props.bucket.bucketArn, props.bucket.arnForObjects('*')],
      }),
    );

    // Cache invalidation after upload, and reading stack outputs to find the bucket and distribution
    this.deployRole.addToPolicy(
      new PolicyStatement({
        effect: Effect.ALLOW,
        actions: ['cloudfront:CreateInvalidation', 'cloudfront:GetInvalidation'],
        resources: [props.distribution.distributionArn],
      }),
    );
    this.deployRole.addToPolicy(
      new PolicyStatement({
        effect: Effect.ALLOW,
        actions: ['cloudformation:DescribeStacks'],
        resources: [`arn:aws:cloudformation:${this.region}:${this.account}:stack/CormieWeb/*`],
      }),
    );

    new CfnOutput(this, 'DeployRoleArn', { value: this.deployRole.roleArn });
  }
}
