#!/bin/sh
# Creates the documents bucket once LocalStack's S3 is ready.
# Mounted into /etc/localstack/init/ready.d, so it runs on every start and is
# safe to re-run: `mb` on an existing bucket is a no-op here.
set -e

BUCKET="${COLDPREP_BUCKET:-coldprep-documents}"

awslocal s3 mb "s3://${BUCKET}" 2>/dev/null || true

# Resumes are personal data: nothing is publicly readable, and downloads go
# through short-lived presigned URLs instead (SRS 7).
awslocal s3api put-public-access-block \
  --bucket "${BUCKET}" \
  --public-access-block-configuration \
  'BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true' \
  2>/dev/null || true

echo "bucket ${BUCKET} ready"
