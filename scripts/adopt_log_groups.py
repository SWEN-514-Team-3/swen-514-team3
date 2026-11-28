"""Adopt this deployment's existing Lambda logs before plan or destroy.
Run from infrastructure after init and package build. Never deletes logs.
"""
import json
import os
import subprocess


def run(*args):
    return subprocess.check_output(args, text=True)


def main():
    project = os.environ.get("TF_VAR_project_name") or "meeting-momentum"
    state = subprocess.run(["terraform", "state", "list"], text=True, capture_output=True)
    if state.returncode and "No state file was found" not in state.stderr:
        raise RuntimeError(state.stderr)
    tracked = set(state.stdout.splitlines())
    for suffix in ("api", "transcribe_api", "db-init", "broadcast"):
        address = 'aws_cloudwatch_log_group.lambda["' + suffix + '"]'
        if address in tracked:
            continue
        name = f"/aws/lambda/{project}-{suffix}"
        groups = json.loads(run("aws", "logs", "describe-log-groups", "--log-group-name-prefix", name, "--output", "json"))
        if any(group["logGroupName"] == name for group in groups["logGroups"]):
            subprocess.run(["terraform", "import", "-input=false", address, name], check=True)


if __name__ == "__main__":
    main()
