#!/usr/bin/env node
import { App } from 'aws-cdk-lib';
import { CertStack } from '../lib/cert-stack.js';
import { CiStack } from '../lib/ci-stack.js';
import { WebStack } from '../lib/web-stack.js';

const app = new App();

// Public facts about the personal AWS account and DNS; fine to commit.
const account = '828560234470';
const region = 'eu-west-2';
const domainName = 'cormie.com';
const hostedZoneId = 'Z31L1SFMV1M77M';
const githubRepo = 'mr-sandy/cormie.com';
const deployBranch = 'master';

// CloudFront only accepts certificates from us-east-1.
const cert = new CertStack(app, 'CormieCert', {
  env: { account, region: 'us-east-1' },
  crossRegionReferences: true,
  domainName,
  hostedZoneId,
});

const web = new WebStack(app, 'CormieWeb', {
  env: { account, region },
  crossRegionReferences: true,
  domainName,
  hostedZoneId,
  certificate: cert.certificate,
});

new CiStack(app, 'CormieCi', {
  env: { account, region },
  githubRepo,
  deployBranch,
  bucket: web.bucket,
  distribution: web.distribution,
});
