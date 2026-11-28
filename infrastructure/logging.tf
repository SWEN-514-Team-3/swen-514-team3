# Managed before functions run; destroyed after functions to avoid recreation.
resource "aws_cloudwatch_log_group" "lambda" {
  for_each          = toset(["api", "transcribe_api", "db-init", "broadcast"])
  name              = "/aws/lambda/${var.project_name}-${each.key}"
  retention_in_days = 14
}
