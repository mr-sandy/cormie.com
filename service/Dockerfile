FROM public.ecr.aws/lambda/dotnet:6.0

# Set the working directory
WORKDIR /var/task

# Copy project files
COPY bin/Release/net6.0/publish/ .

# Set the handler
CMD ["LambdaCalculatorService::LambdaCalculatorService.CalculatorService::AddNumbers"]