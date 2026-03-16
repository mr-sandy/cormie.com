using Microsoft.AspNetCore.Mvc;

namespace LambdaCalculatorService
{
    [ApiController]
    [Route("api/[controller]")]
    public class CalculatorController : ControllerBase
    {
        private readonly CalculatorService _calculatorService;

        public CalculatorController()
        {
            _calculatorService = new CalculatorService();
        }

        [HttpPost("add")]
        public IActionResult Add([FromBody] CalculatorRequest request)
        {
            // Create a mock Lambda context for local development
            var context = new MockLambdaContext();
            var result = _calculatorService.AddNumbers(request, context);
            return Ok(result);
        }
    }
}
