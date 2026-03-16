using Amazon.Lambda.Core;

public class MockLambdaContext : ILambdaContext
{
    public string AwsRequestId => "LocalDevelopment";
    public IClientContext ClientContext => null;
    public string FunctionName => "LocalFunction";
    public string FunctionVersion => "LOCAL";
    public ICognitoIdentity Identity => null;
    public string InvokedFunctionArn => "local:test";
    public ILambdaLogger Logger => new MockLambdaLogger();
    public string LogGroupName => "LocalLogGroup";
    public string LogStreamName => "LocalLogStream";
    public int MemoryLimitInMB => 128;
    public TimeSpan RemainingTime => TimeSpan.FromMinutes(15);
}
