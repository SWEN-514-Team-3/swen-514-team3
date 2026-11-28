# Attribution and license notices

| Component | Use | Source / notice |
|---|---|---|
| oidc-client-ts 3.3.0 | Browser Cognito/OIDC login, PKCE, and session handling | [Upstream](https://github.com/authts/oidc-client-ts), [license](docs/licenses/oidc-client-ts.txt) |
| pg8000 | PostgreSQL access in API, transcription, and database-init packages | [Upstream](https://github.com/tlocke/pg8000), [license](docs/licenses/pg8000.txt) |
| boto3/botocore | AWS SDK used by Lambda and tests | [Upstream](https://github.com/boto/boto3), [notice](docs/licenses/boto3.txt); supplied by the Lambda runtime |
| AWS architecture icons | Service icons embedded in the architecture diagram | [Diagrams AWS collection](https://github.com/mingrammer/diagrams/tree/master/resources/aws), [Diagrams license](docs/licenses/diagrams.txt), [AWS architecture resources](https://aws.amazon.com/architecture/icons/) |

AWS service names and icons belong to Amazon Web Services. The diagram describes this project and does not imply AWS endorsement. Dependency notices apply to their respective components, not a new license for the team's original code. Deployment uses Terraform AWS/archive providers and GitHub Actions referenced in `infrastructure/versions.tf` and `.github/workflows/`; their upstream licenses also apply.

`seed.sql` contains synthetic example users and meeting records. Guide screenshots use synthetic data rendered by the local application. `Recording.m4a` was supplied by the team as a project sample; confirm its authorship/permission with the contributor before final submission. No external recording source has been established in this repository.

OpenAI Codex/ChatGPT assisted with implementation, debugging, tests, UI design, and documentation. The team remains responsible for reviewing, testing, and explaining the code. See the verification section of [USER_GUIDE.md](USER_GUIDE.md).
