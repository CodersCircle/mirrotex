import 'package:flutter_test/flutter_test.dart';
import 'package:mirrotex_remote/models.dart';

void main() {
  test('parses a pairing link', () {
    const d = 'eyJ2IjoxLCJuIjoiUEMiLCJoIjoiaDEiLCJzIjoic2VjcmV0IiwibCI6WyJ3czovLzEuMi4zLjQ6NDc4MDAiXSwiciI6IndzczovL3IuZXgifQ';
    final pc = Pc.parse('mirrotex://pair?d=$d');
    expect(pc, isNotNull);
    expect(pc!.name, 'PC');
    expect(pc.lan.first, 'ws://1.2.3.4:47800');
    expect(pc.room.length, 32);
  });
  test('rejects other links', () => expect(Pc.parse('https://x.y'), isNull));
}
