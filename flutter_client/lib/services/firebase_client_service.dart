import 'dart:convert';
import 'dart:math';

import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:flutter/foundation.dart';
import 'package:google_sign_in/google_sign_in.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../firebase_options.dart';
import '../models/cabinet_models.dart';

class FirebaseClientService {
  static const _localProjectsKey = 'cabinetora_flutter_projects_v1';
  static const _deviceIdKey = 'cabinetora_flutter_device_id';

  final FirebaseAuth _auth = FirebaseAuth.instance;
  late final FirebaseFirestore _db = FirebaseFirestore.instanceFor(
    app: Firebase.app(),
    databaseId: DefaultFirebaseOptions.firestoreDatabaseId,
  );

  Stream<User?> get authStateChanges => _auth.authStateChanges();

  User? get currentFirebaseUser => _auth.currentUser;

  Future<String> getOrCreateDeviceId() async {
    final prefs = await SharedPreferences.getInstance();
    final existing = prefs.getString(_deviceIdKey);
    if (existing != null && existing.isNotEmpty) return existing;
    final rand = Random.secure();
    final code = List.generate(12, (_) => rand.nextInt(36).toRadixString(36)).join();
    final id = 'fl_${DateTime.now().millisecondsSinceEpoch}_$code';
    await prefs.setString(_deviceIdKey, id);
    return id;
  }

  Future<ClientUser> signInWithEmail(String email, String password) async {
    final cred = await _auth.signInWithEmailAndPassword(
      email: email.trim(),
      password: password,
    );
    return syncUserProfile(cred.user!);
  }

  Future<ClientUser> registerWithEmail({
    required String fullName,
    required String email,
    required String password,
    String phone = '',
    String accountType = 'individual',
    String organisationName = '',
  }) async {
    final cred = await _auth.createUserWithEmailAndPassword(
      email: email.trim(),
      password: password,
    );
    await cred.user!.updateDisplayName(fullName.trim());
    return syncUserProfile(
      cred.user!,
      overrideFullName: fullName.trim(),
      overridePhone: phone.trim(),
      overrideAccountType: accountType,
      overrideOrgName: organisationName.trim(),
    );
  }

  Future<ClientUser> signInWithGoogle() async {
    if (kIsWeb) {
      final provider = GoogleAuthProvider()
        ..setCustomParameters({'prompt': 'select_account'});
      final cred = await _auth.signInWithPopup(provider);
      return syncUserProfile(cred.user!);
    }

    final googleUser = await GoogleSignIn().signIn();
    if (googleUser == null) {
      throw FirebaseAuthException(
        code: 'cancelled',
        message: 'Google Sign-In was cancelled.',
      );
    }
    final googleAuth = await googleUser.authentication;
    final credential = GoogleAuthProvider.credential(
      accessToken: googleAuth.accessToken,
      idToken: googleAuth.idToken,
    );
    final cred = await _auth.signInWithCredential(credential);
    return syncUserProfile(cred.user!);
  }

  Future<void> sendPasswordReset(String email) async {
    await _auth.sendPasswordResetEmail(email: email.trim());
  }

  Future<void> signOut() async {
    await _auth.signOut();
    try {
      await GoogleSignIn().signOut();
    } catch (_) {
      // Ignore if not signed in via GoogleSignIn
    }
  }

  Future<ClientUser> syncUserProfile(
    User fbUser, {
    String? overrideFullName,
    String? overridePhone,
    String? overrideAccountType,
    String? overrideOrgName,
  }) async {
    final uid = fbUser.uid;
    final deviceId = await getOrCreateDeviceId();
    final userRef = _db.collection('users').doc(uid);
    final privateRef = userRef.collection('private').doc('info');
    final devRef = userRef.collection('devices').doc(deviceId);

    final fallbackName = overrideFullName?.isNotEmpty == true
        ? overrideFullName!
        : (fbUser.displayName?.trim().isNotEmpty == true
            ? fbUser.displayName!.trim()
            : (fbUser.email?.split('@').first ?? 'CABINETORA User'));
    final email = fbUser.email ?? '$uid@users.cabinetora.local';

    final profileSnap = await userRef.get();
    final privateSnap = await privateRef.get();

    if (!profileSnap.exists || !privateSnap.exists) {
      final batch = _db.batch();
      if (!profileSnap.exists) {
        batch.set(userRef, {
          'uid': uid,
          'displayName': fallbackName,
          'accountType': overrideAccountType ?? 'individual',
          'role': 'client',
          'status': 'active',
          'activeDeviceId': deviceId,
          'createdAt': FieldValue.serverTimestamp(),
          'updatedAt': FieldValue.serverTimestamp(),
        });
      }
      if (!privateSnap.exists) {
        batch.set(privateRef, {
          'uid': uid,
          'email': email,
          'phone': overridePhone ?? '',
          'fullName': fallbackName,
          'billingTimezone': 'Africa/Johannesburg',
          'organisationName':
              overrideOrgName?.isNotEmpty == true ? overrideOrgName : fallbackName,
          'companyDetails': '',
          'companyEmail': email,
          'companyPhone': overridePhone ?? '',
          'subscriptionPlan': 'free',
          'subscriptionStatus': 'free',
          'createdAt': FieldValue.serverTimestamp(),
          'updatedAt': FieldValue.serverTimestamp(),
        });
      }
      await batch.commit();
    }

    await devRef.set({
      'id': deviceId,
      'ownerId': uid,
      'installationId': deviceId,
      'deviceName': kIsWeb ? 'Flutter Web Client' : 'Flutter Mobile Client',
      'platformLabel': kIsWeb ? 'web' : defaultTargetPlatform.name,
      'hasHardwareKey': false,
      'status': 'active',
      'lastActiveAt': FieldValue.serverTimestamp(),
    }, SetOptions(merge: true));

    final freshProfile = (await userRef.get()).data() ?? {};
    final freshPrivate = (await privateRef.get()).data() ?? {};
    final projSnap = await userRef
        .collection('projects')
        .where('ownerId', isEqualTo: uid)
        .limit(50)
        .get();

    return ClientUser(
      uid: uid,
      email: freshPrivate['email']?.toString() ?? email,
      fullName: freshPrivate['fullName']?.toString() ?? fallbackName,
      phone: freshPrivate['phone']?.toString() ?? '',
      accountType: freshProfile['accountType']?.toString() ?? 'individual',
      role: 'client',
      organisationName: freshPrivate['organisationName']?.toString() ?? fallbackName,
      companyDetails: freshPrivate['companyDetails']?.toString() ?? '',
      subscriptionPlan: freshPrivate['subscriptionPlan']?.toString() ?? 'free',
      subscriptionStatus:
          freshPrivate['subscriptionStatus']?.toString() ?? 'free',
      deviceName: kIsWeb ? 'Flutter Web Client' : 'Flutter Mobile Client',
      installationId: deviceId,
      freeProjectLimit: 2,
      freeProjectsUsed: projSnap.size,
    );
  }

  Future<List<Project>> loadProjects(String uid) async {
    try {
      final snap = await _db
          .collection('users')
          .doc(uid)
          .collection('projects')
          .orderBy('updatedAt', descending: true)
          .limit(50)
          .get();
      final list = snap.docs.map((doc) {
        final data = doc.data();
        final rawPayload = data['data'] as Map<String, dynamic>? ?? data;
        return Project.fromJson({...rawPayload, 'id': doc.id});
      }).toList();
      await _cacheLocalProjects(list);
      return list;
    } catch (_) {
      return _loadLocalProjects();
    }
  }

  Future<void> saveProject(String uid, Project project) async {
    final json = project.toJson();
    await _db.collection('users').doc(uid).collection('projects').doc(project.id).set({
      'id': project.id,
      'ownerId': uid,
      'name': project.name,
      'clientName': project.clientName,
      'data': json,
      'updatedAt': FieldValue.serverTimestamp(),
    }, SetOptions(merge: true));

    final current = await _loadLocalProjects();
    final idx = current.indexWhere((p) => p.id == project.id);
    if (idx >= 0) {
      current[idx] = project;
    } else {
      current.insert(0, project);
    }
    await _cacheLocalProjects(current);
  }

  Future<void> deleteProject(String uid, String projectId) async {
    await _db
        .collection('users')
        .doc(uid)
        .collection('projects')
        .doc(projectId)
        .delete();
    final current = await _loadLocalProjects();
    current.removeWhere((p) => p.id == projectId);
    await _cacheLocalProjects(current);
  }

  Future<void> updateWorkshopProfile({
    required String uid,
    required String organisationName,
    required String companyDetails,
  }) async {
    await _db
        .collection('users')
        .doc(uid)
        .collection('private')
        .doc('info')
        .set({
      'organisationName': organisationName.trim(),
      'companyDetails': companyDetails.trim(),
      'updatedAt': FieldValue.serverTimestamp(),
    }, SetOptions(merge: true));
  }

  Future<List<Project>> _loadLocalProjects() async {
    final prefs = await SharedPreferences.getInstance();
    final raw = prefs.getString(_localProjectsKey);
    if (raw == null || raw.isEmpty) return [];
    final decoded = jsonDecode(raw) as List<dynamic>;
    return decoded
        .map((e) => Project.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  Future<void> _cacheLocalProjects(List<Project> projects) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(
      _localProjectsKey,
      jsonEncode(projects.map((p) => p.toJson()).toList()),
    );
  }
}
