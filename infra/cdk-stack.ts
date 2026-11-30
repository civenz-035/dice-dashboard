import * as cdk from 'aws-cdk-lib';
import * as amplify from 'aws-cdk-lib/aws-amplify';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as apigateway from 'aws-cdk-lib/aws-apigateway';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as logs from 'aws-cdk-lib/aws-logs';
import { Construct } from 'constructs';

export class DiceLabStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    // DynamoDB Tables
    const sessionsTable = new dynamodb.Table(this, 'DiceLabSessions', {
      tableName: 'DiceLabSessions',
      partitionKey: { name: 'sessionId', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'userId', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });

    const resultsTable = new dynamodb.Table(this, 'DiceLabResults', {
      tableName: 'DiceLabResults',
      partitionKey: { name: 'sessionId', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'completionTime', type: dynamodb.AttributeType.NUMBER },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });

    // IAM Role for Lambda
    const lambdaRole = new iam.Role(this, 'DiceLabLambdaRole', {
      assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
      description: 'Role for Dice Lab Lambda functions',
    });

    // Add policies
    lambdaRole.addToPolicy(new iam.PolicyStatement({
      actions: [
        'dynamodb:PutItem',
        'dynamodb:GetItem',
        'dynamodb:UpdateItem',
        'dynamodb:DeleteItem',
        'dynamodb:Query',
        'dynamodb:Scan',
      ],
      resources: [sessionsTable.tableArn, resultsTable.tableArn],
    }));

    lambdaRole.addToPolicy(new iam.PolicyStatement({
      actions: [
        'logs:CreateLogGroup',
        'logs:CreateLogStream',
        'logs:PutLogEvents',
      ],
      resources: ['arn:aws:logs:*:*:*'],
    }));

    // Lambda Function
    const diceSimulatorLambda = new lambda.Function(this, 'DiceSimulatorLambda', {
      functionName: 'DiceLabSimulator',
      runtime: lambda.Runtime.PYTHON_3_9,
      handler: 'dice_simulator.lambda_handler',
      code: lambda.Code.fromAsset('./backend/lambda_functions'),
      role: lambdaRole,
      timeout: cdk.Duration.seconds(30),
      memorySize: 512,
      environment: {
        SESSIONS_TABLE: sessionsTable.tableName,
        RESULTS_TABLE: resultsTable.tableName,
      },
      logRetention: logs.RetentionDays.ONE_WEEK,
    });

    // API Gateway
    const api = new apigateway.RestApi(this, 'DiceLabApi', {
      restApiName: 'Dice Lab API',
      description: 'API for Dice Lab simulation',
      defaultCorsPreflightOptions: {
        allowOrigins: apigateway.Cors.ALL_ORIGINS,
        allowMethods: apigateway.Cors.ALL_METHODS,
        allowHeaders: ['Content-Type', 'Authorization'],
      },
    });

    // API Resources
    const simulateResource = api.root.addResource('simulate');
    const controlResource = simulateResource.addResource('control');
    const statusResource = simulateResource.addResource('status');
    const presetsResource = api.root.addResource('presets');
    const configResource = api.root.addResource('config');

    // API Methods
    simulateResource.addMethod('POST', new apigateway.LambdaIntegration(diceSimulatorLambda));
    controlResource.addMethod('POST', new apigateway.LambdaIntegration(diceSimulatorLambda));
    statusResource.addMethod('GET', new apigateway.LambdaIntegration(diceSimulatorLambda));
    presetsResource.addMethod('GET', new apigateway.LambdaIntegration(diceSimulatorLambda));
    configResource.addMethod('GET', new apigateway.LambdaIntegration(diceSimulatorLambda));
    configResource.addMethod('POST', new apigateway.LambdaIntegration(diceSimulatorLambda));

    // Amplify App
    const amplifyApp = new amplify.App(this, 'DiceLabApp', {
      sourceCodeProvider: new amplify.GitHubSourceCodeProvider({
        owner: 'your-username',
        repository: 'dice-lab-dashboard',
        oauthToken: cdk.SecretValue.secretsManager('github-token'),
      }),
      environmentVariables: {
        VITE_API_URL: api.url,
        VITE_API_STAGE: 'prod',
      },
      buildSpec: amplify.BuildSpec.fromObjectToYaml({
        version: 1,
        frontend: {
          phases: {
            preBuild: {
              commands: ['npm ci'],
            },
            build: {
              commands: ['npm run build'],
            },
          },
          artifacts: {
            baseDirectory: 'dist',
            files: ['**/*'],
          },
          cache: {
            paths: ['node_modules/**/*'],
          },
        },
      }),
    });

    // Add a branch (main branch)
    const mainBranch = amplifyApp.addBranch('main', {
      stage: 'PRODUCTION',
      autoBuild: true,
    });

    // Outputs
    new cdk.CfnOutput(this, 'ApiEndpoint', {
      value: api.url,
      description: 'Dice Lab API Endpoint',
    });

    new cdk.CfnOutput(this, 'AmplifyAppUrl', {
      value: `https://main.${amplifyApp.appId}.amplifyapp.com`,
      description: 'Dice Lab Dashboard URL',
    });

    new cdk.CfnOutput(this, 'SessionsTableName', {
      value: sessionsTable.tableName,
      description: 'DynamoDB Sessions Table',
    });

    new cdk.CfnOutput(this, 'ResultsTableName', {
      value: resultsTable.tableName,
    });
  }
}