using MassTransit;

namespace Caps.Architecture.Tests;

public sealed class ConsumerRules
{
    /// <summary>
    /// Queues are named after the consumer class: two services sharing a class name share the queue, and each event
    /// then reaches only one of them (found 2026-12-21: a locked account hid the expert or held the money, not both).
    /// </summary>
    [Fact]
    public void Consumer_class_names_are_unique_across_services()
    {
        var shared = Consumers()
            .GroupBy(x => x.Name)
            .Where(g => g.Count() > 1)
            .Select(g => string.Join(", ", g.Select(x => x.FullName)));

        Assert.Empty(shared);
    }

    private static IEnumerable<Type> Consumers() =>
        Assemblies
            .AllServiceAssemblies()
            .SelectMany(x => Assemblies.Load(x.Assembly).GetTypes())
            .Where(x =>
                x is { IsClass: true, IsAbstract: false } && x.IsAssignableTo(typeof(IConsumer))
            );
}
