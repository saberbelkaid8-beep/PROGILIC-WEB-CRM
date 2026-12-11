import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';

describe('Firestore Security Rules & Blueprint Audit', () => {
  const rules = fs.readFileSync(path.resolve('firestore.rules'), 'utf8');
  const blueprint = JSON.parse(fs.readFileSync(path.resolve('firebase-blueprint.json'), 'utf8'));

  it('enforces rules_version 2, global catch-all deny, and strict isOwner isolation across all user collections', () => {
    expect(rules).toContain("rules_version = '2';");
    expect(rules).toMatch(/match \/\{document=\*\*\} \{\s*allow read, write: if false;\s*\}/);

    const ownerReadWriteCollections = [
      'match /users/{userId}/clients/{clientId}',
      'match /users/{userId}/clients/{clientId}/{subcollection=**}',
      'match /users/{userId}/employees/{employeeId}',
      'match /users/{userId}/backups/{backupId}',
      'match /users/{userId}/tasks/{taskId}',
      'match /users/{userId}/weeklyReports/{reportId}',
      'match /users/{userId}/credits/{creditId}'
    ];

    for (const block of ownerReadWriteCollections) {
      expect(rules).toContain(block);
      const idx = rules.indexOf(block);
      const snippet = rules.slice(idx, idx + 220);
      expect(snippet).toContain('isOwner(userId)');
      expect(snippet).not.toMatch(/allow\s+(read|write|get|list|create|update)\s*:\s*if\s+true/);
    }

    const immutableDeleteCollections = [
      'match /users/{userId}/activities/{activityId}',
      'match /users/{userId}/pushDevices/{deviceId}',
      'match /users/{userId}/notifications/{notificationId}',
      'match /users/{userId}/pushOutbox/{outboxId}',
      'match /users/{userId}/pushIdempotency/{idemId}'
    ];

    for (const block of immutableDeleteCollections) {
      expect(rules).toContain(block);
      const idx = rules.indexOf(block);
      const snippet = rules.slice(idx, idx + 240);
      expect(snippet).toContain('allow get, list, create, update: if isOwner(userId);');
      expect(snippet).toContain('allow delete: if false;');
    }

    // Users root doc blocks open listing while allowing owner CRUD
    const usersIdx = rules.indexOf('match /users/{userId} {');
    expect(usersIdx).toBeGreaterThan(-1);
    const usersSnippet = rules.slice(usersIdx, usersIdx + 240);
    expect(usersSnippet).toContain('allow get: if isOwner(userId);');
    expect(usersSnippet).toContain('allow list: if false;');
    expect(usersSnippet).toContain('allow create, update, delete: if isOwner(userId);');

    // Connectivity verification test doc requires signed-in user
    const testIdx = rules.indexOf('match /test/{docId}');
    expect(testIdx).toBeGreaterThan(-1);
    expect(rules.slice(testIdx, testIdx + 120)).toContain('allow get: if isSignedIn();');
  });

  it('documents every Firestore collection path in firebase-blueprint.json', () => {
    const requiredPaths = [
      'users/{userId}',
      'users/{userId}/clients/{clientId}',
      'users/{userId}/clients/{clientId}/programs/{programId}',
      'users/{userId}/clients/{clientId}/issues/{issueId}',
      'users/{userId}/clients/{clientId}/requirements/{requirementId}',
      'users/{userId}/clients/{clientId}/contacts/{contactId}',
      'users/{userId}/employees/{employeeId}',
      'users/{userId}/activities/{activityId}',
      'users/{userId}/backups/{backupId}',
      'users/{userId}/tasks/{taskId}',
      'users/{userId}/weeklyReports/{reportId}',
      'users/{userId}/credits/{creditId}',
      'users/{userId}/pushDevices/{deviceId}',
      'users/{userId}/notifications/{notificationId}',
      'users/{userId}/pushOutbox/{outboxId}',
      'users/{userId}/pushIdempotency/{idemId}',
      'test/{docId}'
    ];

    for (const p of requiredPaths) {
      expect(blueprint.firestore).toHaveProperty(p);
      const schemaName = blueprint.firestore[p].schema;
      expect(blueprint.entities).toHaveProperty(schemaName);
    }
  });
});
