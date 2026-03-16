using System.Text.Json.Serialization;

namespace LambdaCalculatorService
{
    public class CalculatorResponse
    {
        [JsonPropertyName("sum")]
        public double Sum { get; set; }

        [JsonPropertyName("message")]
        public string Message { get; set; }
    }
}