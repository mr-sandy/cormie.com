using Amazon.Lambda.Core;

namespace LambdaCalculatorService
{

    public class CalculatorService
    {
        [LambdaSerializer(typeof(Amazon.Lambda.Serialization.SystemTextJson.DefaultLambdaJsonSerializer))]
        public CalculatorResponse AddNumbers(CalculatorRequest request, ILambdaContext context = null)
        {
            context?.Logger.LogLine($"Received request to add {request.Num1} and {request.Num2}");

            return new CalculatorResponse
            {
                Sum = request.Num1 + request.Num2,
                Message = $"Successfully added {request.Num1} and {request.Num2}"
            };
        }
    }
}