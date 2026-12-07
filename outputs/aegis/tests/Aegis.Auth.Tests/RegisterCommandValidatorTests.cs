using Aegis.Application.Auth.Register;

namespace Aegis.Auth.Tests;

public sealed class RegisterCommandValidatorTests
{
    private readonly RegisterCommandValidator _validator = new();

    [Fact]
    public void Accepts_registration_with_valid_name_email_and_password()
    {
        var result = _validator.Validate(new RegisterCommand(
            "Nguyen Van A",
            "a@example.com",
            "Abcdefgh1!"));

        Assert.True(result.IsValid);
    }

    [Fact]
    public void Rejects_missing_name_email_and_password()
    {
        var result = _validator.Validate(new RegisterCommand("", "", ""));

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors, error => error.PropertyName == nameof(RegisterCommand.Name));
        Assert.Contains(result.Errors, error => error.PropertyName == nameof(RegisterCommand.Email));
        Assert.Contains(result.Errors, error => error.PropertyName == nameof(RegisterCommand.Password));
    }

    [Theory]
    [InlineData("short1A!")]
    [InlineData("longenough1!")]
    [InlineData("LongEnough!")]
    [InlineData("LongEnough1")]
    public void Rejects_passwords_missing_registration_requirements(string password)
    {
        var result = _validator.Validate(new RegisterCommand(
            "Nguyen Van A",
            "a@example.com",
            password));

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors, error => error.PropertyName == nameof(RegisterCommand.Password));
    }
}
