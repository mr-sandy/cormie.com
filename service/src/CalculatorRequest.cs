using System.Text.Json.Serialization;

namespace LambdaCalculatorService
{
    public class CalculatorRequest
    {
        [JsonPropertyName("num1")]
        public double Num1 { get; set; }

        [JsonPropertyName("num2")]
        public double Num2 { get; set; }
    }
}