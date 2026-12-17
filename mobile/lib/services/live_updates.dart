import 'dart:async';

import 'package:firebase_auth/firebase_auth.dart';
import 'package:socket_io_client/socket_io_client.dart' as io;

import 'api_service.dart';

/// One Socket.IO connection to the MuleGraph API, shared by every screen.
/// When a case is created on any device (web or mobile), [caseChanges] fires so
/// screens can reload their case lists, and [newCases] gives its case ID.
/// [payments] carries each new payment with the model's risk level. The server
/// only accepts sockets that carry the investigator's Firebase ID token.
class LiveUpdates {
  LiveUpdates._();
  static final LiveUpdates instance = LiveUpdates._();

  final _caseChanges = StreamController<void>.broadcast();
  final _newCases = StreamController<String>.broadcast();
  final _payments = StreamController<Map<String, dynamic>>.broadcast();
  io.Socket? _socket;

  Stream<void> get caseChanges {
    _connect();
    return _caseChanges.stream;
  }

  /// Case ID of every case opened on any device.
  Stream<String> get newCases {
    _connect();
    return _newCases.stream;
  }

  /// Every new payment the server stores: the payment row plus `risk_level`.
  Stream<Map<String, dynamic>> get payments {
    _connect();
    return _payments.stream;
  }

  void _connect() {
    if (_socket != null) return;
    // The socket lives at the API's origin, e.g. http://10.228.141.252:5000
    final origin = ApiService.baseUrl.replaceFirst(RegExp(r'/api/?$'), '');
    _socket = io.io(
      origin,
      io.OptionBuilder()
          .setTransports(['websocket'])
          // Asked on every (re)connect, so an expired token is replaced by a fresh one.
          .setAuthFn((send) {
            final user = FirebaseAuth.instance.currentUser;
            if (user == null) return send({});
            user.getIdToken().then((token) => send({'token': token}), onError: (_) => send({}));
          })
          .enableReconnection()
          .build(),
    );
    _socket!.on('case_created', (data) {
      _caseChanges.add(null);
      final caseId = data is Map ? data['case_id']?.toString() : null;
      if (caseId != null) _newCases.add(caseId);
    });
    _socket!.on('new_transaction', (data) {
      if (data is Map) _payments.add(Map<String, dynamic>.from(data));
    });
  }

  /// Closes the connection on sign-out, so the next investigator gets their own.
  void reset() {
    _socket?.dispose();
    _socket = null;
  }
}
