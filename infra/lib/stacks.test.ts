import { App } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { describe, expect, it } from 'vitest';
import { CertStack } from './cert-stack.js';
import { CiStack } from './ci-stack.js';
import { WebStack } from './web-stack.js';

const synth = () => {
  const app = new App();
  const account = '111111111111';
  const domainName = 'cormie.com';
  const hostedZoneId = 'Z0000000000000000000';

  const cert = new CertStack(app, 'TestCert', {
    env: { account, region: 'us-east-1' },
    crossRegionReferences: true,
    domainName,
    hostedZoneId,
  });
  const web = new WebStack(app, 'TestWeb', {
    env: { account, region: 'eu-west-2' },
    crossRegionReferences: true,
    domainName,
    hostedZoneId,
    certificate: cert.certificate,
  });
  const ci = new CiStack(app, 'TestCi', {
    env: { account, region: 'eu-west-2' },
    githubRepo: 'mr-sandy/cormie.com',
    deployBranch: 'master',
    bucket: web.bucket,
    distribution: web.distribution,
  });

  return {
    cert: Template.fromStack(cert),
    web: Template.fromStack(web),
    ci: Template.fromStack(ci),
  };
};

describe('CertStack', () => {
  it('covers the apex and www', () => {
    synth().cert.hasResourceProperties('AWS::CertificateManager::Certificate', {
      DomainName: 'cormie.com',
      SubjectAlternativeNames: ['www.cormie.com'],
      ValidationMethod: 'DNS',
    });
  });
});

describe('WebStack', () => {
  it('keeps the bucket private', () => {
    synth().web.hasResourceProperties('AWS::S3::Bucket', {
      PublicAccessBlockConfiguration: {
        BlockPublicAcls: true,
        BlockPublicPolicy: true,
        IgnorePublicAcls: true,
        RestrictPublicBuckets: true,
      },
    });
  });

  it('serves the apex and www over HTTPS with the www redirect attached', () => {
    synth().web.hasResourceProperties('AWS::CloudFront::Distribution', {
      DistributionConfig: Match.objectLike({
        Aliases: ['cormie.com', 'www.cormie.com'],
        DefaultCacheBehavior: Match.objectLike({
          ViewerProtocolPolicy: 'redirect-to-https',
          FunctionAssociations: [Match.objectLike({ EventType: 'viewer-request' })],
        }),
      }),
    });
  });

  it('redirects www to the apex', () => {
    const functions = synth().web.findResources('AWS::CloudFront::Function');
    const code = Object.values(functions)[0].Properties.FunctionCode as string;
    expect(code).toContain("=== 'www.cormie.com'");
    expect(code).toContain("'https://cormie.com' + request.uri");
  });

  it('creates IPv4 and IPv6 aliases for both names', () => {
    const { web } = synth();
    web.resourceCountIs('AWS::Route53::RecordSet', 4);
    for (const name of ['cormie.com.', 'www.cormie.com.']) {
      for (const type of ['A', 'AAAA']) {
        web.hasResourceProperties('AWS::Route53::RecordSet', { Name: name, Type: type });
      }
    }
  });
});

describe('CiStack', () => {
  it('only trusts GitHub Actions runs on master of mr-sandy/cormie.com', () => {
    synth().ci.hasResourceProperties('AWS::IAM::Role', {
      RoleName: 'cormie-com-deploy-role',
      AssumeRolePolicyDocument: Match.objectLike({
        Statement: [
          Match.objectLike({
            Action: 'sts:AssumeRoleWithWebIdentity',
            Condition: {
              StringEquals: {
                'token.actions.githubusercontent.com:aud': 'sts.amazonaws.com',
                'token.actions.githubusercontent.com:sub': 'repo:mr-sandy/cormie.com:ref:refs/heads/master',
              },
            },
          }),
        ],
      }),
    });
  });
});
