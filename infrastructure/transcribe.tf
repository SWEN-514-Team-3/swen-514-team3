# bucket for temporary file use
resource "aws_s3_bucket" "recordings_bucket" {
  bucket        = var.recordings_bucket_name
  bucket_prefix = var.recordings_bucket_name == null ? "${var.project_name}-recordings-" : null
  force_destroy = true

#   tags = {
#     Name        = "MyBucket"
#     Environment = "Dev"
#   }
# }

variable "recordings_bucket_name" {
  description = "Optional exact name for the frontend S3 bucket;"
  type        = string
  default     = null
}

variable "recordings_bucket_prefix" {
  description = "Prefix for Terraform-generated bucket names (at most 35 characters)."
  type        = string
  default     = "meeting-momentum-recordings-"
  validation {
    condition     = length(var.recordings_bucket_prefix) <= 35
    error_message = "The bucket prefix must be at most 35 characters to leave room for Terraform's suffix."
  }
}

# Included primary-AI sample, deployed automatically by Setup.
resource "aws_s3_object" "sample_recording" {
  bucket       = aws_s3_bucket.recordings_bucket.id
  key          = "samples/Recording.m4a"
  source       = "${path.root}/../Recording.m4a"
  etag         = filemd5("${path.root}/../Recording.m4a")
  content_type = "audio/mp4"
}

# folder recordings get dropped into
resource "aws_s3_object" "folder1" {
  bucket = aws_s3_bucket.recordings_bucket.id
  key    = "recordings/"
}

resource "aws_security_group" "transcribe_endpoint" {
  name        = "${var.project_name}-transcribe-endpoint"
  description = "Transcribe PrivateLink HTTPS from application Lambda only"
  vpc_id      = module.networking.vpc_id
}

resource "aws_vpc_security_group_ingress_rule" "transcribe_https" {
  security_group_id            = aws_security_group.transcribe_endpoint.id
  referenced_security_group_id = module.networking.lambda_security_group_id
  ip_protocol                  = "tcp"
  from_port                    = 443
  to_port                      = 443
}

resource "aws_vpc_security_group_egress_rule" "lambda_transcribe" {
  security_group_id            = module.networking.lambda_security_group_id
  referenced_security_group_id = aws_security_group.transcribe_endpoint.id
  ip_protocol                  = "tcp"
  from_port                    = 443
  to_port                      = 443
}

data "aws_prefix_list" "s3_prefix" {
  name = "com.amazonaws.${var.aws_region}.s3"
}

resource "aws_vpc_security_group_egress_rule" "lambda_s3" {
  security_group_id = module.networking.lambda_security_group_id
  prefix_list_id    = data.aws_prefix_list.s3_prefix.id
  ip_protocol       = "tcp"
  from_port         = 443
  to_port           = 443
}

resource "aws_vpc_endpoint" "transcribe" {
  vpc_id              = module.networking.vpc_id
  service_name        = "com.amazonaws.${var.aws_region}.transcribe"
  vpc_endpoint_type   = "Interface"
  private_dns_enabled = true
  subnet_ids          = module.networking.private_subnet_ids
  security_group_ids  = [aws_security_group.transcribe_endpoint.id]

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { AWS = aws_iam_role.lambda.arn }
      Action = [
        "transcribe:StartTranscriptionJob",
        "transcribe:GetTranscriptionJob",
        "transcribe:ListTranscriptionJobs"
      ]
      Resource = "*"
      Condition = {
        ArnEquals = { "aws:PrincipalArn" = aws_iam_role.lambda.arn }
      }
    }]
  })
}

# Combined iam policies for both transcribe & s3
resource "aws_iam_role_policy" "lambda_transcribe" {
  name = "${var.project_name}-transcribe-access"
  role = aws_iam_role.lambda.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect = "Allow"
      Action = [
        "transcribe:StartTranscriptionJob",
        "transcribe:GetTranscriptionJob",
        "transcribe:ListTranscriptionJobs"
      ]
      Resource = "*"
      },
      {
        Effect = "Allow"
        Action = [
          "s3:GetObject",
          "s3:PutObject"
        ]
        Resource = "${aws_s3_bucket.recordings_bucket.arn}/*"
      }
    ]
  })
}

# create transcribe route
resource "aws_apigatewayv2_route" "transcribe" {
  api_id               = aws_apigatewayv2_api.http.id
  route_key            = "POST /transcribe"
  target               = "integrations/${aws_apigatewayv2_integration.transcribe_lambda.id}"
  authorization_type   = "JWT"
  authorizer_id        = aws_apigatewayv2_authorizer.cognito.id
  authorization_scopes = ["openid"]
}

resource "aws_apigatewayv2_route" "transcribe_status" {
  api_id               = aws_apigatewayv2_api.http.id
  route_key            = "GET /transcribe/{jobId}"
  target               = "integrations/${aws_apigatewayv2_integration.transcribe_lambda.id}"
  authorization_type   = "JWT"
  authorizer_id        = aws_apigatewayv2_authorizer.cognito.id
  authorization_scopes = ["openid"]
}
