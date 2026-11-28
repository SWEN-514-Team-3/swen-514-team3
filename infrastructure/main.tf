module "frontend" {
  source        = "./modules/frontend"
  bucket_name   = var.frontend_bucket_name
  bucket_prefix = "${var.project_name}-frontend-"
}

module "networking" {
  source = "./modules/networking"
  name   = var.project_name
}

module "database" {
  source            = "./modules/database"
  name              = var.project_name
  database_name     = var.database_name
  subnet_ids        = module.networking.private_subnet_ids
  security_group_id = module.networking.database_security_group_id
}

module "authentication" {
  source      = "./modules/authentication"
  name        = var.project_name
  website_url = module.frontend.website_url
}
resource "aws_s3_object" "auth_config" {
  bucket        = module.frontend.bucket_name
  key           = "auth-config.json"
  content_type  = "application/json"
  cache_control = "no-store"
  content = jsonencode({
    api_url      = aws_apigatewayv2_api.http.api_endpoint
    authority    = module.authentication.issuer
    domain       = module.authentication.domain
    client_id    = module.authentication.client_id
    redirect_uri = "${module.frontend.website_url}/"
  })
}

resource "aws_iam_role" "lambda" {
  name = "${var.project_name}-api-lambda-role"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Action = "sts:AssumeRole"
      Effect = "Allow"
      Principal = {
        Service = "lambda.amazonaws.com"
      }
    }]
  })
}

resource "aws_iam_role_policy_attachment" "lambda_logs" {
  role       = aws_iam_role.lambda.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaVPCAccessExecutionRole"
}

# Allow Lambda to read the database credentials from Secrets Manager
resource "aws_iam_role_policy" "lambda_db_secret" {
  name = "${var.project_name}-db-secret-access"
  role = aws_iam_role.lambda.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = ["secretsmanager:GetSecretValue"]
      Resource = module.database.db_secret_arn
    }]
  })
}

# API Lambda
resource "aws_lambda_function" "api" {
  function_name = "${var.project_name}-api"
  role          = aws_iam_role.lambda.arn
  runtime       = "python3.12"
  handler       = "handler.lambda_handler"

  filename         = data.archive_file.api.output_path
  source_code_hash = data.archive_file.api.output_base64sha256

  timeout     = 25
  memory_size = 256

  # Required for access to the private PostgreSQL database
  vpc_config {
    subnet_ids         = module.database.subnet_ids
    security_group_ids = [module.networking.lambda_security_group_id]
  }

  environment {
    variables = {
      BEDROCK_MODEL_ID = var.bedrock_model_id
      DB_HOST          = module.database.db_endpoint
      DB_NAME          = module.database.db_name
      DB_SECRET_ARN    = module.database.db_secret_arn
      SNS_TOPIC_ARN    = module.notifications.reminder_sns_topic_arn
    }
  }

  depends_on = [
    aws_cloudwatch_log_group.lambda,
    aws_iam_role_policy_attachment.lambda_logs,
    aws_iam_role_policy.lambda_db_secret,
    aws_iam_role_policy.lambda_bedrock,
    aws_vpc_endpoint.bedrock,
    aws_vpc_endpoint.sns
  ]
}

# vpc for s3
resource "aws_vpc_endpoint" "s3" {
  vpc_id            = module.networking.vpc_id
  service_name      = "com.amazonaws.${var.aws_region}.s3"
  vpc_endpoint_type = "Gateway"
  route_table_ids   = module.networking.private_route_table_ids
}

# transcribe api lambda
resource "aws_lambda_function" "transcribe_api" {
  function_name = "${var.project_name}-transcribe_api"
  role          = aws_iam_role.lambda.arn
  handler       = "transcribe_handler.lambda_handler"
  runtime       = "python3.12"

  filename         = data.archive_file.api_transcribe.output_path
  source_code_hash = data.archive_file.api_transcribe.output_base64sha256

  timeout     = 25
  memory_size = 256

  vpc_config {
    subnet_ids         = module.networking.private_subnet_ids
    security_group_ids = [module.networking.lambda_security_group_id]
  }

  environment {
    variables = {
      S3_BUCKET_NAME = aws_s3_bucket.recordings_bucket.bucket
      DB_HOST        = module.database.db_endpoint
      DB_NAME        = module.database.db_name
      DB_SECRET_ARN  = module.database.db_secret_arn
    }
  }

  depends_on = [
    aws_cloudwatch_log_group.lambda,
    aws_iam_role_policy_attachment.lambda_logs,
    aws_iam_role_policy.lambda_transcribe,
    aws_iam_role_policy.lambda_db_secret,
    aws_vpc_endpoint.secretsmanager,
    aws_vpc_endpoint.transcribe,
    aws_vpc_endpoint.s3
  ]
}


# HTTP API Gateway
resource "aws_apigatewayv2_api" "http" {
  name          = "${var.project_name}-api"
  protocol_type = "HTTP"

  cors_configuration {
    allow_origins = [
      module.frontend.website_url
    ]
    allow_methods = [
      "GET", "POST", "PUT", "PATCH", "OPTIONS"
    ]
    allow_headers = [
      "Content-Type", "Authorization"
    ]
    max_age = 300
  }
}

resource "aws_apigatewayv2_integration" "lambda" {
  api_id                 = aws_apigatewayv2_api.http.id
  integration_type       = "AWS_PROXY"
  integration_uri        = aws_lambda_function.api.invoke_arn
  integration_method     = "POST"
  payload_format_version = "2.0"
}

resource "aws_apigatewayv2_integration" "transcribe_lambda" {
  api_id                 = aws_apigatewayv2_api.http.id
  integration_type       = "AWS_PROXY"
  integration_uri        = aws_lambda_function.transcribe_api.invoke_arn
  integration_method     = "POST"
  payload_format_version = "2.0"
}

# Health-check route
resource "aws_apigatewayv2_route" "health" {
  api_id    = aws_apigatewayv2_api.http.id
  route_key = "GET /health"
  target    = "integrations/${aws_apigatewayv2_integration.lambda.id}"
}

# Meeting routes
resource "aws_apigatewayv2_route" "meetings" {
  for_each = toset([
    "GET /meetings",
    "POST /meetings",
    "GET /meetings/{id}",
    "PUT /meetings/{id}"
  ])

  api_id             = aws_apigatewayv2_api.http.id
  route_key          = each.value
  target             = "integrations/${aws_apigatewayv2_integration.lambda.id}"
  authorization_type = "JWT"
  authorizer_id      = aws_apigatewayv2_authorizer.cognito.id
}

# Action item routes
resource "aws_apigatewayv2_route" "action_items" {
  api_id             = aws_apigatewayv2_api.http.id
  route_key          = "GET /action-items"
  target             = "integrations/${aws_apigatewayv2_integration.lambda.id}"
  authorization_type = "JWT"
  authorizer_id      = aws_apigatewayv2_authorizer.cognito.id
}

resource "aws_apigatewayv2_stage" "default" {
  api_id      = aws_apigatewayv2_api.http.id
  name        = "$default"
  auto_deploy = true
}

resource "aws_lambda_permission" "api_gateway" {
  statement_id  = "AllowHttpApiInvoke"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.api.function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.http.execution_arn}/*/*"
}

resource "aws_lambda_permission" "api_gateway_transcribe" {
  statement_id  = "AllowExecutionFromAPIGateway"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.transcribe_api.function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.http.execution_arn}/*/*"
}


resource "aws_iam_role_policy" "lambda_manage_reminders" {
  name = "${var.project_name}-manage-reminders"
  role = aws_iam_role.lambda.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect = "Allow"
        Action = [
          "scheduler:CreateSchedule",
          "scheduler:UpdateSchedule",
          "scheduler:DeleteSchedule",
          "scheduler:GetSchedule"
        ]
        Resource = "arn:aws:scheduler:${var.aws_region}:*:schedule/default/*"
      },
      {
        Effect   = "Allow"
        Action   = ["iam:PassRole"]
        Resource = module.notifications.scheduler_sns_role_arn
        Condition = {
          StringEquals = {
            "iam:PassedToService" = "scheduler.amazonaws.com"
          }
        }
      }
    ]
  })
}

data "archive_file" "api_transcribe" {
  type        = "zip"
  source_dir  = "${path.module}/../build/api"
  output_path = "${path.module}/.terraform/transcribe-api-lambda.zip"
}

# The package is built by lambda/db_init/build.sh (handler plus the pg8000
# database driver). Run that script first if you run terraform on your own machine.
data "archive_file" "api" {
  type        = "zip"
  source_dir  = "${path.module}/../build/api"
  output_path = "${path.module}/.terraform/api-lambda.zip"
}

module "notifications" {
  source         = "./modules/notifications"
  project_name   = var.project_name
  reminder_email = var.reminder_email
}
