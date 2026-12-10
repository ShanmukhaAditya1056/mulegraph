import 'dart:async';

import 'package:firebase_auth/firebase_auth.dart';
import 'package:socket_io_client/socket_io_client.dart' as io;

import 'api_service.dart';

/// One Socket.IO connection to the MuleGraph API, shared by every screen.
/// When a case is created on any device (web or mobile), [caseChanges] fires so
/// screens can reload their case lists. The server only accepts sockets that
/// carry the investigator's Firebase ID token.
class LiveUpdates {
  LiveUpdates._();
  static final LiveUpdates instance = LiveUpdates._();

  final _caseChanges = StreamController<void>.broadcast();
  io.Socket? _socket;

  Stream<void> get caseChanges {
    _connect();
    return _caseChanges.stream;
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
    _socket!.on('case_created', (_) => _caseChanges.add(null));
  }

  /// Closes the connection on sign-out, so the next investigator gets their own.
  void reset() {
    _socket?.dispose();
    _socket = null;
  }
}
