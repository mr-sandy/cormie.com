using Amazon.Lambda.Core;

public class MockLambdaLogger : ILambdaLogger
{
    public void Log(string message) => Console.WriteLine(message);
    public void LogLine(string message) => Console.WriteLine(message);
}