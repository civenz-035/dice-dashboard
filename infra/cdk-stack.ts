import * as cdk from 'aws-cdk-lib';
import * as amplify from 'aws-cdk-lib/aws-amplify';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as apigateway from 'aws-cdk-lib/aws-apigateway';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as s3deploy from 'aws-cdk-lib/aws-s3-deployment';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins';
import { Construct } from 'constructs';

export class DiceLabStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    // Create S3 bucket for static website hosting
    const websiteBucket = new s3.Bucket(this, 'DiceLabWebsiteBucket', {
      bucketName: 'dice-lab-website',
      websiteIndexDocument: 'index.html',
      websiteErrorDocument: 'index.html',
      publicReadAccess: true,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });

    // Create CloudFront distribution
    const distribution = new cloudfront.Distribution(this, 'DiceLabDistribution', {
      defaultBehavior: {
        origin: new origins.S3Origin(websiteBucket),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        cachePolicy: cloudfront.CachePolicy.CACHING_OPTIMIZED,
      },
      defaultRootObject: 'index.html',
      errorResponses: [
        {
          httpStatus: 403,
          responseHttpStatus: 200,
          responsePagePath: '/index.html',
        },
        {
          httpStatus: 404,
          responseHttpStatus: 200,
          responsePagePath: '/index.html',
        },
      ],
    });

    // Create DynamoDB Tables for session and bet history
    const sessionsTable = new dynamodb.Table(this, 'DiceLabSessions', {
      tableName: 'DiceLabSessions',
      partitionKey: { name: 'sessionId', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'userId', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });

    const betHistoryTable = new dynamodb.Table(this, 'DiceLabBetHistory', {
      tableName: 'DiceLabBetHistory',
      partitionKey: { name: 'eventId', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'timestamp', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });

    // Create Lambda function for the API
    const apiLambda = new lambda.Function(this, 'DiceLabApiLambda', {
      functionName: 'DiceLabApi',
      runtime: lambda.Runtime.PYTHON_3_9,
      handler: 'lambda_handler.handler',
      code: lambda.Code.fromAsset('./backend/lambda_functions'),
      timeout: cdk.Duration.seconds(30),
      memorySize: 1024,
      environment: {
        SESSIONS_TABLE: sessionsTable.tableName,
        BET_HISTORY_TABLE: betHistoryTable.tableName,
        STAKE_API_BASE_URL: 'https://stake.bz',
      },
      logRetention: logs.RetentionDays.ONE_WEEK,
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
      resources: [sessionsTable.tableArn, betHistoryTable.tableArn],
    }));

    lambdaRole.addToPolicy(new iam.PolicyStatement({
      actions: [
        'logs:CreateLogGroup',
        'logs:CreateLogStream',
        'logs:PutLogEvents',
      ],
      resources: ['arn:aws:logs:*:*:*'],
    }));

    // Add policy for Stake API access (if needed)
    lambdaRole.addToPolicy(new iam.PolicyStatement({
      actions: ['states:StartExecution'],
      resources: ['*'],
    }));

    // Set the role for the Lambda function
    apiLambda.role = lambdaRole;

    // Create API Gateway
    const api = new apigateway.RestApi(this, 'DiceLabApi', {
      restApiName: 'Dice Lab API',
      description: 'API for Dice Lab simulation and betting',
      defaultCorsPreflightOptions: {
        allowOrigins: apigateway.Cors.ALL_ORIGINS,
        allowMethods: apigateway.Cors.ALL_METHODS,
        allowHeaders: ['Content-Type', 'Authorization'],
      },
    });

    // API Resources
    const fusionResource = api.root.addResource('fusion');
    const configResource = fusionResource.addResource('config');
    const liveResource = fusionResource.addResource('live');
    const historyResource = fusionResource.addResource('history');
    const strategiesResource = fusionResource.addResource('strategies');

    // API Methods
    configResource.addMethod('GET', new apigateway.LambdaIntegration(apiLambda));
    configResource.addMethod('POST', new apigateway.LambdaIntegration(apiLambda));
    
    liveResource.addMethod('GET', new apigateway.LambdaIntegration(apiLambda));
    liveResource.addMethod('POST', new apigateway.LambdaIntegration(apiLambda));
    
    historyResource.addMethod('GET', new apigateway.LambdaIntegration(apiLambda));
    historyResource.addMethod('POST', new apigateway.LambdaIntegration(apiLambda));
    historyResource.addMethod('DELETE', new apigateway.LambdaIntegration(apiLambda));
    
    strategiesResource.addMethod('GET', new apigateway.LambdaIntegration(apiLambda));
    strategiesResource.addMethod('POST', new apigateway.LambdaIntegration(apiLambda));
    strategiesResource.addMethod('DELETE', new apigateway.LambdaIntegration(apiLambda));

    // Create Cognito User Pool for authentication (optional)
    const userPool = new cognito.UserPool(this, 'DiceLabUserPool', {
      userPoolName: 'DiceLabUserPool',
      selfSignUpEnabled: true,
      autoVerify: {
        email: true,
      },
      standardAttributes: {
        email: {
          required: true,
          mutable: true,
        },
      },
      passwordPolicy: {
        minLength: 8,
        requireLowercase: true,
        requireUppercase: true,
        requireDigits: true,
        requireSymbols: true,
      },
    });

    // Create Cognito User Pool Client
    const userPoolClient = new cognito.UserPoolClient(this, 'DiceLabUserPoolClient', {
      userPool: userPool,
      generateSecret: false,
      authFlows: {
        adminUserPassword: true,
        userSrp: true,
        userPassword: true,
      },
      oAuth: {
        flows: {
          implicit: true,
        },
        scopes: [cognito.OAuthScope.PROFILE],
        callbackUrls: [distribution.distributionDomainName],
      },
    });

    // Add Cognito authorizer to API Gateway (optional)
    const authorizer = new apigateway.CognitoUserPoolsAuthorizer(this, 'DiceLabAuthorizer', {
      cognitoUserPools: [userPool],
    });

    // Apply authorizer to sensitive endpoints (optional)
    // liveResource.addMethod('POST', new apigateway.LambdaIntegration(apiLambda), {
    //   authorizationType: apigateway.AuthorizationType.COGNITO,
    //   authorizer: authorizer,
    // });

    // Deploy the frontend
    new s3deploy.BucketDeployment(this, 'DeployWebsite', {
      sources: [s3deploy.Source.asset('./frontend/dist')],
      destinationBucket: websiteBucket,
      distribution: distribution,
      distributionPaths: ['/*'],
    });

    // Add outputs
    new cdk.CfnOutput(this, 'WebsiteURL', {
      value: distribution.distributionDomainName,
      description: 'Website URL',
    });

    new cdk.CfnOutput(this, 'ApiEndpoint', {
      value: api.url,
      description: 'API Endpoint',
    });

    new cdk.CfnOutput(this, 'SessionsTableName', {
      value: sessionsTable.tableName,
      description: 'DynamoDB Sessions Table',
    });

    new cdk.CfnOutput(this, 'BetHistoryTableName', {
      value: betHistoryTable.tableName,
      description: 'DynamoDB Bet History Table',
    });

    new cdk.CfnOutput(this, 'UserPoolId', {
      value: userPool.userPoolId,
      description: 'Cognito User Pool ID',
    });

    new cdk.CfnOutput(this, 'UserPoolClientId', {
      value: userPoolClient.userPoolClientId,
      description: 'Cognito User Pool Client ID',
    });
  }
}